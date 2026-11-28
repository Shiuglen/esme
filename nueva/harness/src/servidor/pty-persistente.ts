// Gestor de Terminal Persistente Aislada (`PTY` / proceso interactivo de larga vida) dentro de `AislamientoBwrap`.
// Patrón clean-room de OpenCode v2.2.5 (`persistentPty.{create,snapshot,handoff,connectToken}`) endurecido con las
// garantías de Esme:
//  - Aislamiento kernel obligatorio con `AislamientoBwrap` (`--unshare-net` por defecto, `--die-with-parent`,
//    `--new-session`, `--cap-drop ALL`, HOME tapado con tmpfs y zócalos de agente ocultos). Falla cerrado sin `bwrap`.
//  - Buffer circular estrictamente acotado en bytes (`BufferCircularBytes`, 4 KiB..2 MiB) inmune a bombas de salida (OOM).
//  - Redacción profunda de secretos tanto al ingerir cada bloque como al ensamblar `snapshot()` (captura secretos partidos
//    entre fronteras de chunks).
//  - Tokens de conexión/handoff de un solo uso con entropía criptográfica (256 bits), TTL corto, vinculados a `ptyId`,
//    comparados en tiempo constante (`timingSafeEqual` sobre SHA-256) y consumidos atómicamente.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { AislamientoBwrap, argsBase } from "../aislamiento/bwrap.js";
import { zocalosPorDefecto } from "../aislamiento/secretos.js";

export const MAX_BYTES_BUFFER_PTY_DEFECTO = 256 * 1024; // 256 KiB
export const MIN_BYTES_BUFFER_PTY = 4 * 1024; // 4 KiB
export const MAX_BYTES_BUFFER_PTY_TECHO = 2 * 1024 * 1024; // 2 MiB
export const MAX_SESIONES_PTY_DEFECTO = 8;
export const TTL_TOKEN_PTY_DEFECTO_MS = 30_000;
export const TTL_TOKEN_PTY_MAX_MS = 120_000;
const MAX_TOKENS_POR_PTY = 8;
const MAX_BYTES_ESCRITURA_PTY = 16 * 1024;
const RAICES_SISTEMA = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc"] as const;
const ID_PTY_SEGURO = /^pty-[a-f0-9]{10,16}$/;

const sha256Buf = (s: string): Buffer => createHash("sha256").update(s, "utf8").digest();

/**
 * Redacción profunda de secretos sobre salidas de terminal preservando saltos de línea y longitud
 * (sin el truncado de 400 caracteres pensado para mensajes cortos de error).
 */
export function redactarSecretosPty(texto: string): string {
  if (!texto) return texto;
  let limpio = texto.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  // 1. Bloques PEM completos y bloques PEM truncados (sin línea END por corte de chunk o ring buffer)
  limpio = limpio.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    "[CLAVE-PRIVADA-REDACTADA]",
  );
  limpio = limpio.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*/g, "[CLAVE-PRIVADA-REDACTADA]");
  // 2. Credenciales en URIs (`scheme://user:pass@`)
  limpio = limpio.replace(/([a-z][a-z0-9+.-]*:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[CREDENCIALES-REDACTADAS]@");
  // 3. Cabeceras HTTP sensibles (`Cookie`, `Set-Cookie`, `Authorization`, `Proxy-Authorization`, `X-Api-Key`)
  limpio = limpio.replace(/(\b(?:Set-)?Cookie\s*:\s*)([^\r\n]+)/gi, "$1[COOKIE-REDACTADA]");
  limpio = limpio.replace(/(\b(?:Proxy-)?Authorization\s*:\s*|\bX-Api-Key\s*:\s*)([^\r\n]+)/gi, "$1[SECRETO-REDACTADO]");
  // 4. Tokens Bearer/Basic, prefijos conocidos de proveedores y JWT
  limpio = limpio.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, "$1 [SECRETO-REDACTADO]");
  limpio = limpio.replace(
    /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
    "[TOKEN-REDACTADO]",
  );
  limpio = limpio.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[JWT-REDACTADO]");
  // 5. Pares JSON con claves sensibles (MAYÚSCULAS, snake_case, camelCase o kebab-case)
  limpio = limpio.replace(
    /("[A-Za-z0-9_-]*(?:api[-_]?key|secret|token|password|passwd|passphrase|credential|auth|authorization|private[-_]?key|cookie|session[-_]?id)[A-Za-z0-9_-]*"\s*:\s*")([^"]+)(")/gi,
    "$1[SECRETO-REDACTADO]$3",
  );
  // 6. Pares clave=valor o clave:valor en texto plano/env
  limpio = limpio.replace(
    /(\b[A-Z0-9_]*(?:API[-_]?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|AUTH|CREDENTIAL)[A-Z0-9_]*\s*[:=]\s*["']?)([^\s"',;}\])]{4,})(["']?)/gi,
    "$1[SECRETO-REDACTADO]$3",
  );
  return limpio;
}

/**
 * Buffer circular estrictamente acotado en bytes: garantiza uso de memoria O(maxBytes) incluso bajo
 * una bomba de salida de decenas de megabytes (`yes` / `dd` / bucle infinito).
 */
export class BufferCircularBytes {
  readonly maxBytes: number;
  private trozos: Buffer[] = [];
  private _bytesActuales = 0;
  private _bytesTotales = 0;
  private _bytesDescartados = 0;

  constructor(maxBytes = MAX_BYTES_BUFFER_PTY_DEFECTO) {
    this.maxBytes = Math.max(MIN_BYTES_BUFFER_PTY, Math.min(MAX_BYTES_BUFFER_PTY_TECHO, Math.floor(maxBytes)));
  }

  get bytesActuales(): number {
    return this._bytesActuales;
  }

  get bytesTotales(): number {
    return this._bytesTotales;
  }

  get bytesDescartados(): number {
    return this._bytesDescartados;
  }

  get truncado(): boolean {
    return this._bytesDescartados > 0;
  }

  empujar(dato: Buffer | string): void {
    const buf = typeof dato === "string" ? Buffer.from(dato, "utf8") : dato;
    if (buf.length === 0) return;
    this._bytesTotales += buf.length;

    if (buf.length >= this.maxBytes) {
      const descartadoAhora = this._bytesActuales + (buf.length - this.maxBytes);
      this._bytesDescartados += descartadoAhora;
      const cola = Buffer.from(buf.subarray(buf.length - this.maxBytes));
      this.trozos = [cola];
      this._bytesActuales = cola.length;
      return;
    }

    this.trozos.push(Buffer.from(buf));
    this._bytesActuales += buf.length;

    while (this._bytesActuales > this.maxBytes && this.trozos.length > 0) {
      const exceso = this._bytesActuales - this.maxBytes;
      const primero = this.trozos[0]!;
      if (primero.length <= exceso) {
        this.trozos.shift();
        this._bytesActuales -= primero.length;
        this._bytesDescartados += primero.length;
      } else {
        this.trozos[0] = primero.subarray(exceso);
        this._bytesActuales -= exceso;
        this._bytesDescartados += exceso;
      }
    }
  }

  leerTexto(): string {
    if (this.trozos.length === 0) return "";
    return Buffer.concat(this.trozos, this._bytesActuales).toString("utf8");
  }

  limpiar(): void {
    this.trozos = [];
    this._bytesActuales = 0;
  }

  /** Registra bytes descartados directamente (p. ej. cabeza de un chunk más grande que `maxBytes`) sin inyectar bytes nulos. */
  registrarDescartados(bytes: number): void {
    if (!Number.isFinite(bytes) || bytes <= 0) return;
    const n = Math.floor(bytes);
    this._bytesTotales += n;
    this._bytesDescartados += n;
  }
}

export type EstadoSesionPty = "activa" | "terminada" | "cerrada";

export type ResumenPty = {
  readonly id: string;
  readonly etiqueta: string;
  readonly estado: EstadoSesionPty;
  readonly carpeta: string;
  readonly aislado: true;
  readonly red: boolean;
  readonly soloLectura: boolean;
  readonly creadaEn: string;
  readonly ultimaActividadEn: string;
  readonly bytesActuales: number;
  readonly bytesTotales: number;
  readonly bytesDescartados: number;
  readonly maxBytesBuffer: number;
  readonly truncado: boolean;
  readonly codigoSalida: number | null;
  readonly senalSalida: string | null;
  readonly handoffs: number;
  readonly consumidorActual?: string;
};

export type SnapshotPty = {
  readonly id: string;
  readonly estado: EstadoSesionPty;
  readonly aislado: true;
  readonly red: boolean;
  readonly contenido: string;
  readonly bytesActuales: number;
  readonly bytesTotales: number;
  readonly bytesDescartados: number;
  readonly maxBytesBuffer: number;
  readonly truncado: boolean;
  readonly capturadoEn: string;
  readonly huellaSha256: string;
  readonly handoffs: number;
  readonly consumidorActual?: string;
};

export type TokenConexionPty = {
  readonly token: string;
  readonly ptyId: string;
  readonly creadoEn: string;
  readonly expiraEn: string;
  readonly ttlMs: number;
  readonly unSoloUso: true;
};

export type ResultadoHandoffPty =
  | {
      readonly ok: true;
      readonly ptyId: string;
      readonly consumidor: string;
      readonly snapshot: SnapshotPty;
    }
  | {
      readonly ok: false;
      readonly motivo: "pty-no-encontrado" | "pty-cerrado" | "token-invalido-o-expirado";
      readonly error: string;
    };

export type OpcionesCrearPty = {
  /** Carpeta de trabajo montada dentro de `bwrap`. */
  readonly carpeta: string;
  /** Etiqueta descriptiva corta para la Cabina. */
  readonly etiqueta?: string;
  /** Orden opcional a ejecutar dentro de `/bin/sh -c` (sin ella, abre `/bin/sh` interactivo aislado). */
  readonly orden?: string;
  /** Si `true`, monta `carpeta` en solo lectura (`--ro-bind`). Por defecto `false` (escritura solo en `carpeta`, `.git` siempre `--ro-bind`). */
  readonly soloLectura?: boolean;
  /** Red dentro de `bwrap` (por defecto `false`: `--unshare-net`). */
  readonly red?: boolean;
  /** Tope de bytes del buffer circular de salida (por defecto 256 KiB; acotado a 4 KiB..2 MiB). */
  readonly maxBytesBuffer?: number;
};

export type OpcionesGestorPty = {
  readonly aislamiento?: AislamientoBwrap;
  readonly maxSesionesActivas?: number;
  readonly maxBytesBufferDefecto?: number;
  readonly ttlTokenDefectoMs?: number;
  /** Permite crear sesiones PTY con red (`red: true`). Por defecto `false` (fail-closed: siempre `--unshare-net`). */
  readonly permitirRed?: boolean;
  /** Reloj inyectable (ms) para pruebas deterministas de expiración de tokens. */
  readonly ahora?: () => number;
  /** Gancho opcional para notificar a la Cabina cuando cambia el estado de sesiones PTY. */
  readonly alCambio?: (resumen: ResumenPty) => void;
};

type RegistroToken = {
  readonly idToken: string;
  readonly hash: Buffer;
  readonly ptyId: string;
  readonly expiraEnMs: number;
  usado: boolean;
};

type SesionPtyInterna = {
  readonly id: string;
  readonly etiqueta: string;
  readonly carpeta: string;
  readonly red: boolean;
  readonly soloLectura: boolean;
  readonly creadaEn: string;
  ultimaActividadEn: string;
  estado: EstadoSesionPty;
  readonly buffer: BufferCircularBytes;
  readonly hijo: ChildProcess;
  codigoSalida: number | null;
  senalSalida: string | null;
  handoffs: number;
  consumidorActual?: string;
  readonly tokens: Map<string, RegistroToken>;
};

export function esIdPtySeguro(raw: string): boolean {
  return typeof raw === "string" && ID_PTY_SEGURO.test(raw);
}

function estaDentroPty(padreReal: string, hijoReal: string): boolean {
  const rel = path.relative(padreReal, hijoReal);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * Defensa en profundidad para `GestorPtyPersistente.crear()` (incluso invocado directamente fuera de HTTP):
 * rechaza ancestros symlink, raíz `/`, `os.homedir()`, carpetas del sistema, credenciales y `mente_v2`.
 */
async function validarCarpetaSeguraPty(carpetaRaw: string): Promise<string> {
  if (!carpetaRaw || typeof carpetaRaw !== "string" || carpetaRaw.includes("\0") || carpetaRaw.length > 512) {
    throw new Error("carpeta inválida para sesión PTY");
  }
  const resueltaLex = path.resolve(carpetaRaw);
  // Comprueba que ni la hoja ni ningún ancestro intermedio sea un enlace simbólico
  const raizLex = path.parse(resueltaLex).root;
  let cursor = resueltaLex;
  while (cursor !== raizLex) {
    const st = await lstat(cursor).catch(() => null);
    if (!st) throw new Error("la carpeta del PTY no existe o no es accesible");
    if (st.isSymbolicLink()) {
      throw new Error(`carpeta PTY rechazada por enlace simbólico en ruta/ancestro: ${cursor}`);
    }
    const padre = path.dirname(cursor);
    if (padre === cursor) break;
    cursor = padre;
  }
  const stHoja = await lstat(resueltaLex).catch(() => null);
  if (!stHoja || !stHoja.isDirectory()) {
    throw new Error("la carpeta del PTY no es un directorio");
  }
  const carpetaReal = await realpath(resueltaLex);
  const raizFs = path.parse(carpetaReal).root;
  const hogarReal = await realpath(homedir()).catch(() => path.resolve(homedir()));
  if (carpetaReal === raizFs || carpetaReal === hogarReal) {
    throw new Error("carpeta PTY prohibida (raíz del sistema o directorio personal completo)");
  }
  const sufijoMenteV2 = `${path.sep}data${path.sep}mente_v2`;
  if (
    carpetaReal.endsWith(sufijoMenteV2) ||
    carpetaReal.includes(`${sufijoMenteV2}${path.sep}`) ||
    path.basename(carpetaReal) === "mente_v2"
  ) {
    throw new Error("carpeta PTY prohibida (memoria protegida mente_v2)");
  }
  const prohibidas = [
    "/etc",
    "/proc",
    "/sys",
    "/dev",
    "/root",
    "/boot",
    path.join(hogarReal, ".ssh"),
    path.join(hogarReal, ".gnupg"),
    path.join(hogarReal, ".aws"),
    path.join(hogarReal, ".claude"),
    path.join(hogarReal, ".netrc"),
    path.join(hogarReal, ".config", "Esme", "mente"),
    path.join(hogarReal, "Daimon", "data", "mente_v2"),
  ];
  for (const p of prohibidas) {
    const pReal = await realpath(p).catch(() => path.resolve(p));
    if (estaDentroPty(pReal, carpetaReal) || estaDentroPty(carpetaReal, pReal)) {
      throw new Error("carpeta PTY prohibida (sistema, credenciales o ancestro protegido)");
    }
  }
  return carpetaReal;
}

/** Construye los argumentos estrictos de `bwrap` para una sesión PTY persistente aislada. */
export function construirArgsBwrapPty(
  base: { readonly disableUserns: boolean },
  o: {
    readonly carpetaReal: string;
    readonly soloLectura: boolean;
    readonly red: boolean;
    readonly orden?: string;
    readonly home?: string;
  },
): string[] {
  const a: string[] = [...argsBase(o.red, base.disableUserns)];
  for (const r of RAICES_SISTEMA) {
    try {
      const s = lstatSync(r);
      if (s.isSymbolicLink()) a.push("--symlink", readlinkSync(r), r);
      else if (s.isDirectory()) a.push("--ro-bind", r, r);
    } catch { /* no existe en este sistema */ }
  }
  if (o.red) {
    try {
      const d = path.dirname(realpathSync("/etc/resolv.conf"));
      if (d.startsWith("/run/") && !RAICES_SISTEMA.some((x) => d === x || d.startsWith(x + path.sep))) {
        a.push("--ro-bind", d, d);
      }
    } catch { /* sin resolv.conf */ }
  }
  a.push("--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp");

  // Tapar HOME real con tmpfs vacío
  const homes = new Set<string>();
  for (const h of [o.home, homedir()]) {
    if (h && existsSync(h)) {
      try { homes.add(realpathSync(h)); } catch { /* ignora */ }
    }
  }
  for (const h of homes) a.push("--tmpfs", h);

  // Tapar zócalos de escape (ssh-agent, gpg-agent, docker, bus de sesión)
  const ocultas = new Set<string>([...homes, "/tmp"]);
  const yaOculta = (r: string) => [...ocultas].some((h) => r === h || r.startsWith(h + path.sep));
  for (const z of zocalosPorDefecto()) {
    try {
      const r = realpathSync(z);
      if (yaOculta(r)) continue;
      if (statSync(r).isDirectory()) {
        a.push("--tmpfs", r);
        ocultas.add(r);
      } else {
        a.push("--ro-bind", "/dev/null", r);
      }
    } catch { /* no existe */ }
  }

  // Carpeta de trabajo (escritura o solo lectura; `.git` SIEMPRE solo lectura)
  a.push(o.soloLectura ? "--ro-bind" : "--bind", o.carpetaReal, o.carpetaReal);
  const puntoGit = path.join(o.carpetaReal, ".git");
  try {
    const sg = lstatSync(puntoGit);
    if (sg.isFile() || sg.isDirectory()) a.push("--ro-bind", puntoGit, puntoGit);
  } catch { /* sin .git */ }

  a.push("--remount-ro", "/");
  a.push("--clearenv");
  const envMin: Record<string, string> = {
    PATH: "/usr/local/bin:/usr/bin:/bin",
    HOME: "/tmp",
    TMPDIR: "/tmp",
    LANG: "C.UTF-8",
    TERM: "xterm-256color",
    NO_COLOR: "1",
  };
  for (const [k, v] of Object.entries(envMin)) a.push("--setenv", k, v);
  a.push("--chdir", o.carpetaReal, "--");
  if (o.orden !== undefined && o.orden.trim().length > 0) {
    a.push("/bin/sh", "-c", o.orden);
  } else {
    a.push("/bin/sh");
  }
  return a;
}

function matarGrupo(hijo: ChildProcess): void {
  try {
    if (hijo.pid) process.kill(-hijo.pid, "SIGKILL");
  } catch {
    try { hijo.kill("SIGKILL"); } catch { /* ya terminó */ }
  }
}

export class GestorPtyPersistente {
  private readonly aislamiento: AislamientoBwrap;
  private readonly maxSesionesActivas: number;
  private readonly maxBytesBufferDefecto: number;
  private readonly ttlTokenDefectoMs: number;
  private readonly permitirRed: boolean;
  private readonly ahora: () => number;
  private readonly alCambio?: (resumen: ResumenPty) => void;
  private readonly sesiones = new Map<string, SesionPtyInterna>();
  private creacionesEnCurso = 0;
  private cerrado = false;

  constructor(o: OpcionesGestorPty = {}) {
    this.aislamiento = o.aislamiento ?? new AislamientoBwrap();
    this.maxSesionesActivas = Math.max(1, Math.min(32, Math.floor(o.maxSesionesActivas ?? MAX_SESIONES_PTY_DEFECTO)));
    this.maxBytesBufferDefecto = Math.max(
      MIN_BYTES_BUFFER_PTY,
      Math.min(MAX_BYTES_BUFFER_PTY_TECHO, Math.floor(o.maxBytesBufferDefecto ?? MAX_BYTES_BUFFER_PTY_DEFECTO)),
    );
    this.ttlTokenDefectoMs = Math.max(
      1_000,
      Math.min(TTL_TOKEN_PTY_MAX_MS, Math.floor(o.ttlTokenDefectoMs ?? TTL_TOKEN_PTY_DEFECTO_MS)),
    );
    this.permitirRed = o.permitirRed === true;
    this.ahora = o.ahora ?? (() => Date.now());
    this.alCambio = o.alCambio;
  }

  private resumenDe(s: SesionPtyInterna): ResumenPty {
    return {
      id: s.id,
      etiqueta: s.etiqueta,
      estado: s.estado,
      carpeta: s.carpeta,
      aislado: true,
      red: s.red,
      soloLectura: s.soloLectura,
      creadaEn: s.creadaEn,
      ultimaActividadEn: s.ultimaActividadEn,
      bytesActuales: s.buffer.bytesActuales,
      bytesTotales: s.buffer.bytesTotales,
      bytesDescartados: s.buffer.bytesDescartados,
      maxBytesBuffer: s.buffer.maxBytes,
      truncado: s.buffer.truncado,
      codigoSalida: s.codigoSalida,
      senalSalida: s.senalSalida,
      handoffs: s.handoffs,
      ...(s.consumidorActual ? { consumidorActual: s.consumidorActual } : {}),
    };
  }

  private purgarTokensExpirados(s: SesionPtyInterna): void {
    const t = this.ahora();
    for (const [k, reg] of s.tokens) {
      if (reg.usado || t > reg.expiraEnMs) s.tokens.delete(k);
    }
  }

  /** Crea una nueva sesión PTY persistente OBLIGATORIAMENTE dentro de `AislamientoBwrap`. */
  async crear(o: OpcionesCrearPty): Promise<ResumenPty> {
    if (this.cerrado) throw new Error("gestor PTY cerrándose");
    if (o.red === true && !this.permitirRed) {
      throw new Error("sesión PTY con red rechazada (fail-closed: permitirRed no está habilitado)");
    }
    const activas = [...this.sesiones.values()].filter((s) => s.estado === "activa").length;
    if (activas + this.creacionesEnCurso >= this.maxSesionesActivas) {
      throw new Error(`límite de sesiones PTY activas alcanzado (${this.maxSesionesActivas})`);
    }
    // Reserva atómica antes del primer `await` para cerrar carreras TOCTOU concurrentes
    this.creacionesEnCurso++;
    try {
      const carpetaReal = await validarCarpetaSeguraPty(o.carpeta);
      if (o.orden !== undefined && (typeof o.orden !== "string" || o.orden.includes("\0") || o.orden.length > 4096)) {
        throw new Error("orden PTY inválida");
      }

      const listo = await this.aislamiento.preparado();
      if (!listo) {
        const est = await this.aislamiento.disponible();
        throw new Error(`PTY persistente bloqueado fail-closed: AislamientoBwrap no disponible (${est.motivo ?? "desconocido"})`);
      }

      const red = o.red === true;
      const soloLectura = o.soloLectura === true;
      const args = construirArgsBwrapPty(listo, {
        carpetaReal,
        soloLectura,
        red,
        ...(o.orden !== undefined ? { orden: o.orden } : {}),
      });

      const hijo = spawn(listo.ruta, args, { env: {}, stdio: ["pipe", "pipe", "pipe"], detached: true });
      const id = `pty-${randomBytes(6).toString("hex")}`;
      const ahoraIso = new Date(this.ahora()).toISOString();
      const etiquetaLimpia = (o.etiqueta ?? path.basename(carpetaReal) ?? "terminal")
        .replace(/[\0\r\n]/g, " ")
        .trim()
        .slice(0, 80) || "terminal";

      const sesion: SesionPtyInterna = {
        id,
        etiqueta: etiquetaLimpia,
        carpeta: carpetaReal,
        red,
        soloLectura,
        creadaEn: ahoraIso,
        ultimaActividadEn: ahoraIso,
        estado: "activa",
        buffer: new BufferCircularBytes(o.maxBytesBuffer ?? this.maxBytesBufferDefecto),
        hijo,
        codigoSalida: null,
        senalSalida: null,
        handoffs: 0,
        tokens: new Map(),
      };
      this.sesiones.set(id, sesion);

      const ingerir = (chunk: Buffer) => {
        sesion.ultimaActividadEn = new Date(this.ahora()).toISOString();
        // Acota primero al tope del buffer circular (evita convertir decenas de MB en string bajo una bomba de salida)
        if (chunk.length > sesion.buffer.maxBytes) {
          const previos = sesion.buffer.bytesActuales;
          sesion.buffer.limpiar();
          sesion.buffer.registrarDescartados(previos + (chunk.length - sesion.buffer.maxBytes));
          const cola = chunk.subarray(chunk.length - sesion.buffer.maxBytes);
          const textoRedactado = redactarSecretosPty(cola.toString("utf8"));
          sesion.buffer.empujar(Buffer.from(textoRedactado, "utf8"));
          return;
        }
        const textoRedactado = redactarSecretosPty(chunk.toString("utf8"));
        sesion.buffer.empujar(Buffer.from(textoRedactado, "utf8"));
      };

      hijo.stdout?.on("data", ingerir);
      hijo.stderr?.on("data", ingerir);
      hijo.on("error", () => {
        if (sesion.estado === "activa") {
          sesion.estado = "terminada";
          sesion.ultimaActividadEn = new Date(this.ahora()).toISOString();
          this.alCambio?.(this.resumenDe(sesion));
        }
      });
      hijo.once("close", (codigo, senal) => {
        sesion.codigoSalida = codigo;
        sesion.senalSalida = senal;
        if (sesion.estado === "activa") {
          sesion.estado = "terminada";
          sesion.ultimaActividadEn = new Date(this.ahora()).toISOString();
          this.alCambio?.(this.resumenDe(sesion));
        }
      });

      const resumen = this.resumenDe(sesion);
      this.alCambio?.(resumen);
      return resumen;
    } finally {
      this.creacionesEnCurso = Math.max(0, this.creacionesEnCurso - 1);
    }
  }

  /** Envía entrada estándar controlada a una sesión PTY activa. */
  escribir(id: string, texto: string): void {
    const s = this.sesiones.get(id);
    if (!s) throw new Error(`sesión PTY no encontrada: ${id}`);
    if (s.estado !== "activa" || !s.hijo.stdin || s.hijo.stdin.destroyed) {
      throw new Error(`la sesión PTY ${id} no está activa`);
    }
    if (typeof texto !== "string" || Buffer.byteLength(texto, "utf8") > MAX_BYTES_ESCRITURA_PTY) {
      throw new Error(`entrada PTY excede límite de ${MAX_BYTES_ESCRITURA_PTY} bytes`);
    }
    s.ultimaActividadEn = new Date(this.ahora()).toISOString();
    s.hijo.stdin.write(texto);
  }

  /** Captura una instantánea inmutable, redactada de secretos y sellada con SHA-256 del buffer circular. */
  snapshot(id: string): SnapshotPty | undefined {
    const s = this.sesiones.get(id);
    if (!s) return undefined;
    // Segunda pasada de redacción sobre el buffer completo ensamblado: atrapa secretos partidos entre fronteras de chunks.
    const contenido = redactarSecretosPty(s.buffer.leerTexto());
    const huellaSha256 = createHash("sha256").update(contenido, "utf8").digest("hex");
    return {
      id: s.id,
      estado: s.estado,
      aislado: true,
      red: s.red,
      contenido,
      bytesActuales: s.buffer.bytesActuales,
      bytesTotales: s.buffer.bytesTotales,
      bytesDescartados: s.buffer.bytesDescartados,
      maxBytesBuffer: s.buffer.maxBytes,
      truncado: s.buffer.truncado,
      capturadoEn: new Date(this.ahora()).toISOString(),
      huellaSha256,
      handoffs: s.handoffs,
      ...(s.consumidorActual ? { consumidorActual: s.consumidorActual } : {}),
    };
  }

  /** Emite un token efímero de UN SOLO USO con TTL corto vinculado únicamente a `ptyId`. */
  emitirTokenConexion(ptyId: string, ttlMs?: number): TokenConexionPty {
    const s = this.sesiones.get(ptyId);
    if (!s) throw new Error(`sesión PTY no encontrada: ${ptyId}`);
    if (s.estado === "cerrada") throw new Error(`la sesión PTY ${ptyId} ya está cerrada`);
    this.purgarTokensExpirados(s);
    if (s.tokens.size >= MAX_TOKENS_POR_PTY) {
      const masViejo = s.tokens.keys().next().value;
      if (masViejo) s.tokens.delete(masViejo);
    }
    const ttlEfectivo = Math.max(
      1_000,
      Math.min(TTL_TOKEN_PTY_MAX_MS, Math.floor(ttlMs ?? this.ttlTokenDefectoMs)),
    );
    const ahoraMs = this.ahora();
    const expiraEnMs = ahoraMs + ttlEfectivo;
    const token = randomBytes(32).toString("base64url");
    const idToken = randomBytes(6).toString("hex");
    s.tokens.set(idToken, {
      idToken,
      hash: sha256Buf(token),
      ptyId,
      expiraEnMs,
      usado: false,
    });
    return {
      token,
      ptyId,
      creadoEn: new Date(ahoraMs).toISOString(),
      expiraEn: new Date(expiraEnMs).toISOString(),
      ttlMs: ttlEfectivo,
      unSoloUso: true,
    };
  }

  /**
   * Consume atómicamente un token de un solo uso comparándolo en tiempo constante (`timingSafeEqual` sobre SHA-256).
   * Jamás permite reutilización, expiración ni cruce entre sesiones PTY distintas.
   */
  consumirTokenConexion(ptyId: string, tokenRecibido: string): boolean {
    const s = this.sesiones.get(ptyId);
    if (!s || s.estado === "cerrada") return false;
    if (typeof tokenRecibido !== "string" || tokenRecibido.length < 16 || tokenRecibido.length > 256) {
      return false;
    }
    this.purgarTokensExpirados(s);
    const hashRecibido = sha256Buf(tokenRecibido);
    let coincidencia: RegistroToken | undefined;
    const ahoraMs = this.ahora();
    // Recorremos todos los registros vigentes para no filtrar por tiempo cuál coincidió
    for (const reg of s.tokens.values()) {
      const igual = timingSafeEqual(hashRecibido, reg.hash);
      if (igual && !reg.usado && reg.ptyId === ptyId && ahoraMs <= reg.expiraEnMs) {
        coincidencia = reg;
      }
    }
    if (!coincidencia) return false;
    coincidencia.usado = true;
    s.tokens.delete(coincidencia.idToken);
    return true;
  }

  /** Traspasa la sesión PTY a un nuevo consumidor validando y quemando el token efímero de un solo uso. */
  handoff(ptyId: string, tokenRecibido: string, consumidor = "cabina"): ResultadoHandoffPty {
    const s = this.sesiones.get(ptyId);
    if (!s) return { ok: false, motivo: "pty-no-encontrado", error: `sesión PTY no encontrada: ${ptyId}` };
    if (s.estado === "cerrada") return { ok: false, motivo: "pty-cerrado", error: `la sesión PTY ${ptyId} ya está cerrada` };
    if (!this.consumirTokenConexion(ptyId, tokenRecibido)) {
      return { ok: false, motivo: "token-invalido-o-expirado", error: "token de conexión PTY inválido, expirado o ya utilizado" };
    }
    const etiquetaConsumidor = String(consumidor || "cabina").replace(/[\0\r\n]/g, " ").trim().slice(0, 64) || "cabina";
    s.handoffs++;
    s.consumidorActual = etiquetaConsumidor;
    s.ultimaActividadEn = new Date(this.ahora()).toISOString();
    const snap = this.snapshot(ptyId)!;
    this.alCambio?.(this.resumenDe(s));
    return { ok: true, ptyId, consumidor: etiquetaConsumidor, snapshot: snap };
  }

  /** Lista resúmenes públicos de todas las sesiones PTY (sin filtrar jamás tokens ni contenido sin redactar). */
  listar(): readonly ResumenPty[] {
    return [...this.sesiones.values()].map((s) => this.resumenDe(s));
  }

  obtenerResumen(id: string): ResumenPty | undefined {
    const s = this.sesiones.get(id);
    return s ? this.resumenDe(s) : undefined;
  }

  /** Termina el grupo de procesos aislado de una sesión PTY e invalida todos sus tokens pendientes. */
  async cerrarSesion(id: string): Promise<ResumenPty | undefined> {
    const s = this.sesiones.get(id);
    if (!s) return undefined;
    s.tokens.clear();
    if (s.estado !== "cerrada") {
      s.estado = "cerrada";
      s.ultimaActividadEn = new Date(this.ahora()).toISOString();
      try { s.hijo.stdin?.end(); } catch { /* cerrado */ }
      if (s.hijo.exitCode === null && s.hijo.signalCode === null) {
        const espera = new Promise<void>((res) => { s.hijo.once("close", () => res()); });
        matarGrupo(s.hijo);
        await Promise.race([espera, new Promise<void>((r) => { setTimeout(r, 1500).unref(); })]);
      }
      this.alCambio?.(this.resumenDe(s));
    }
    return this.resumenDe(s);
  }

  /** Cierra todas las sesiones PTY activas al detener el servidor. */
  async cerrarTodo(): Promise<void> {
    this.cerrado = true;
    await Promise.allSettled([...this.sesiones.keys()].map((id) => this.cerrarSesion(id)));
  }
}

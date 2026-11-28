// Puente ligero Mente Viva (daimon/) <-> Harness: obtiene un bloque quirúrgico <memoria_esme>
// (< 1.500 fichas, con fuente y fecha por recuerdo) vía HTTP compartido (`daimon serve`) o proceso
// MCP (`daimon serve-mcp`), con timeout duro y degradación limpia si la mente no está levantada.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ClienteMcp, transporteStdio } from "../mcp/cliente.js";

/** Límite estricto: menos de 1.500 fichas (4 caracteres/ficha). */
export const MAX_FICHAS_BLOQUE = 1499;
export const MAX_CHARS_BLOQUE = MAX_FICHAS_BLOQUE * 4;
export const ARCHIVO_SERVIDOR_MENTE = ".servidor.json";
const MAX_BYTES_SERVIDOR_JSON = 16 * 1024;
const TIMEOUT_HTTP_POR_DEFECTO_MS = 3_000;
const TIMEOUT_MCP_POR_DEFECTO_MS = 8_000;
const HOSTS_LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export type CategoriaRecuerdo = "hecho" | "decision" | "episodio" | "recuerdo" | "rea";

export interface RecuerdoMente {
  readonly id: string;
  readonly texto: string;
  readonly tipo: string;
  readonly fuente: string;
  readonly fecha: string;
  readonly categoria?: CategoriaRecuerdo;
}

export interface OpcionesClienteMenteHttp {
  readonly modo: "http";
  /** URL base del cerebro compartido (`http://127.0.0.1:<puerto>`). */
  readonly url: string;
  /** Token Bearer anunciado por `daimon serve`. */
  readonly token: string;
  readonly timeoutMs?: number;
  readonly cliente?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface InfoServidorMente {
  readonly url: string;
  readonly token: string;
  readonly port: number;
  readonly pid: number | null;
  readonly rutaArchivo: string;
}

export interface OpcionesClienteMenteMcp {
  readonly modo: "mcp";
  /** Binario de daimon o intérprete Python (por defecto `daimon`). */
  readonly comando?: string;
  /** Argumentos exactos; si se omiten, se usa `["serve-mcp", "--home", home, "--compacto", "--max-chars", ...]`. */
  readonly args?: readonly string[];
  /** Carpeta de la mente (obligatoria si no se pasan `args`). */
  readonly home?: string;
  /** Si se indica, intenta descubrir `<homeMente>/.servidor.json` y reutilizar el servidor HTTP caliente antes de lanzar subproceso stdio. */
  readonly homeMente?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly maxChars?: number;
  readonly cliente?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface OpcionesClienteMenteAuto {
  readonly modo?: "auto";
  /** Carpeta de la mente: descubre `.servidor.json` para reutilizar el servidor HTTP caliente y hace fallback limpio a stdio MCP. */
  readonly homeMente: string;
  readonly comando?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly maxChars?: number;
  readonly cliente?: string;
  readonly fetchImpl?: typeof fetch;
}

export type OpcionesClienteMente = OpcionesClienteMenteHttp | OpcionesClienteMenteMcp | OpcionesClienteMenteAuto;

export interface ConsultaMemoria {
  readonly consulta: string;
  /** Motor del harness (p. ej. "claude", "opencode", "gemini"). */
  readonly motor?: string;
  /** Carpeta del proyecto actual para priorizar hechos vigentes de ese ámbito. */
  readonly carpeta?: string;
  /** Presupuesto máximo de fichas (se acota siempre a < 1.500). */
  readonly maxFichas?: number;
  /** Tope máximo de caracteres (se acota siempre a <= 5.996). */
  readonly maxChars?: number;
  /** Identificador de tarea activa (evita autorreferencia en episodios). */
  readonly tarea?: string;
}

export interface ResultadoBloqueMemoria {
  readonly ok: boolean;
  readonly disponible: boolean;
  /** Bloque `<memoria_esme>...</memoria_esme>` listo para inyectar en `sistema` (vacío si degrada o no hay recuerdos). */
  readonly bloque: string;
  readonly recuerdos: readonly RecuerdoMente[];
  readonly ids: readonly string[];
  readonly fichasEstimadas: number;
  readonly origen: "http" | "mcp" | "degradado";
  readonly motivo?: string;
}

export interface ResultadoGuardarRecuerdo {
  readonly ok: boolean;
  readonly disponible: boolean;
  readonly id?: string;
  readonly detalle?: string;
  readonly motivo?: string;
}

export interface ResultadoFeedbackMemoria {
  readonly ok: boolean;
  readonly disponible: boolean;
  readonly motivo?: string;
}

export function estimarFichas(texto: string): number {
  return texto ? Math.ceil(texto.length / 4) : 0;
}

/** Valida que una URL apunte estrictamente a HTTP en loopback (`127.0.0.1` / `localhost` / `::1`). */
export function esUrlLoopbackValida(url: string): boolean {
  if (typeof url !== "string") return false;
  const limpia = url.trim();
  if (!limpia || /[\r\n\0]/.test(limpia)) return false;
  try {
    const u = new URL(limpia);
    if (u.protocol !== "http:") return false;
    if (u.username || u.password || u.search || u.hash) return false;
    if (u.pathname !== "" && u.pathname !== "/") return false;
    if (!HOSTS_LOOPBACK.has(u.hostname.toLowerCase())) return false;
    const puerto = Number(u.port);
    return Number.isInteger(puerto) && puerto >= 1 && puerto <= 65535;
  } catch {
    return false;
  }
}

function procesoVivo(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    return code === "EPERM";
  }
}

/**
 * Descubre el servidor HTTP caliente anunciado en `<homeMente>/.servidor.json` usando
 * `O_RDONLY | O_NOFOLLOW` + `fstat` (sin ventana TOCTOU). Rechaza enlaces simbólicos,
 * archivos escribibles por grupo/otros (`mode & 0o022 != 0`), propietarios ajenos,
 * tamaños excesivos, URLs fuera de loopback y PIDs inválidos o muertos.
 */
export function descubrirServidorMente(homeMente: string): InfoServidorMente | null {
  if (typeof homeMente !== "string" || !homeMente.trim()) return null;
  const rutaArchivo = join(homeMente, ARCHIVO_SERVIDOR_MENTE);
  let fd = -1;
  try {
    const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
    fd = openSync(rutaArchivo, flags);
    const st = fstatSync(fd);
    if (!st.isFile()) return null;
    if (st.size <= 0 || st.size > MAX_BYTES_SERVIDOR_JSON) return null;
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) return null;
    if ((st.mode & 0o022) !== 0) return null;
    const texto = readFileSync(fd, "utf-8");
    if (Buffer.byteLength(texto, "utf-8") > MAX_BYTES_SERVIDOR_JSON) return null;
    const bruto = JSON.parse(texto) as {
      url?: unknown;
      port?: unknown;
      token?: unknown;
      pid?: unknown;
    };
    if (!bruto || typeof bruto !== "object") return null;
    const urlCruda = typeof bruto.url === "string"
      ? bruto.url.trim()
      : typeof bruto.port === "number" && Number.isInteger(bruto.port)
        ? `http://127.0.0.1:${bruto.port}`
        : "";
    if (!esUrlLoopbackValida(urlCruda)) return null;
    const token = typeof bruto.token === "string" ? bruto.token.trim() : "";
    if (!token) return null;
    let pid: number | null = null;
    if (bruto.pid !== undefined && bruto.pid !== null) {
      if (typeof bruto.pid !== "number" || !Number.isInteger(bruto.pid) || bruto.pid <= 0) return null;
      if (!procesoVivo(bruto.pid)) return null;
      pid = bruto.pid;
    }
    const parsed = new URL(urlCruda);
    const port = Number(parsed.port);
    return {
      url: `http://${parsed.hostname}:${port}`,
      token,
      port,
      pid,
      rutaArchivo,
    };
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd);
      } catch {
        // ignorar
      }
    }
  }
}

function sanearContenidoXml(texto: string): string {
  return texto
    .replace(/<\s*\/?\s*memoria_esme\b[^>]*>?/gi, "[etiqueta-omitida]")
    .replace(/\s+/g, " ")
    .trim();
}

function escaparAtributoAcotado(valor: string, maxEscapado: number): string {
  if (maxEscapado <= 0) return "";
  const limpio = valor.replace(/\s+/g, " ").trim();
  let out = "";
  for (const ch of limpio) {
    const esc =
      ch === "&" ? "&amp;" :
      ch === '"' ? "&quot;" :
      ch === "<" ? "&lt;" :
      ch === ">" ? "&gt;" :
      ch;
    if (out.length + esc.length > maxEscapado) break;
    out += esc;
  }
  return out.trimEnd();
}

function cortarPorPalabras(texto: string, tope: number): string {
  if (texto.length <= tope) return texto;
  if (tope <= 1) return texto.slice(0, Math.max(0, tope));
  const corte = texto.slice(0, tope - 1);
  const idx = corte.lastIndexOf(" ");
  if (idx >= Math.min(48, Math.floor(tope * 0.5))) {
    return `${corte.slice(0, idx).trimEnd()}…`;
  }
  return `${corte.trimEnd()}…`;
}

/**
 * Extrae recuerdos con su fuente y fecha a partir del texto devuelto por `recall` (modo compacto o clásico).
 */
export function parsearRecuerdosTexto(texto: string, idsRespaldo: readonly string[] = []): {
  readonly recuerdos: RecuerdoMente[];
  readonly ids: string[];
} {
  const limp = (texto || "").trim();
  if (!limp || /^sin recuerdos relevantes\.?$/i.test(limp)) {
    return { recuerdos: [], ids: [] };
  }

  const ids: string[] = [...idsRespaldo];
  const mPie = limp.match(/\[recuerdos:\s*([^\]]+)\]\s*$/);
  if (mPie && mPie[1]) {
    for (const trozo of mPie[1].split(",")) {
      const id = trozo.replace(/\(\+\d+\s+más\)/i, "").trim();
      if (id && id !== "—" && !ids.includes(id)) ids.push(id);
    }
  }

  const sinPie = mPie ? limp.slice(0, mPie.index).trim() : limp;
  const recuerdos: RecuerdoMente[] = [];
  let categoriaActual: CategoriaRecuerdo = "recuerdo";

  const detectarCategoria = (linea: string): CategoriaRecuerdo | null => {
    const l = linea.toLowerCase();
    if (l.startsWith("[hechos vigentes]")) return "hecho";
    if (l.startsWith("[episodios de tareas]")) return "episodio";
    if (l.startsWith("[decisiones")) return "decision";
    if (l.startsWith("[referencias técnicas") || l.startsWith("[rea]")) return "rea";
    if (l.startsWith("[recuerdos relevantes]")) return "recuerdo";
    return null;
  };

  // Soporta líneas de modo compacto (`- [tipo · fuente · AAAA-MM-DD] texto`) y bloques separados por `\n---\n`
  const bloques = sinPie.includes("\n---\n") ? sinPie.split(/\n---\n/) : sinPie.split(/\r?\n/);
  let indiceId = 0;
  let indiceEp = 0;

  const siguienteId = (tipo: string): string => {
    if (categoriaActual === "episodio" || tipo.toLowerCase() === "episodio") {
      indiceEp++;
      return `ep-${indiceEp}`;
    }
    const id = ids[indiceId] ?? `mem-${indiceId + 1}`;
    indiceId++;
    return id;
  };

  for (const crudo of bloques) {
    const linea = crudo.trim();
    if (!linea) continue;
    const cat = detectarCategoria(linea);
    if (cat) {
      categoriaActual = cat;
      continue;
    }
    const sinVinieta = linea.replace(/^-\s+/, "");
    // Formato compacto: [tipo · fuente · 2026-11-15 (· extra)] texto
    const m3 = sinVinieta.match(/^\[([^·\]]+?)\s*·\s*([^·\]]+?)\s*·\s*(\d{4}-\d{2}-\d{2}|sin-fecha)(?:\s*·\s*[^\]]+)?\]\s*(.+)$/s);
    if (m3 && m3[1] && m3[2] && m3[3] && m3[4]) {
      const tipo = m3[1].trim();
      recuerdos.push({
        id: siguienteId(tipo),
        tipo,
        fuente: m3[2].trim(),
        fecha: m3[3].trim(),
        texto: sanearContenidoXml(m3[4]),
        categoria: categoriaActual,
      });
      continue;
    }
    // Formato clásico: [tipo · 2026-11-15] texto
    const m2 = sinVinieta.match(/^\[([^·\]]+?)\s*·\s*(\d{4}-\d{2}-\d{2})(?:\s*·\s*([^\]]+))?\]\s*(.+)$/s);
    if (m2 && m2[1] && m2[2] && m2[4]) {
      const tipo = m2[1].trim();
      recuerdos.push({
        id: siguienteId(tipo),
        tipo,
        fuente: m2[3]?.trim() || "mente-esme",
        fecha: m2[2].trim(),
        texto: sanearContenidoXml(m2[4]),
        categoria: categoriaActual,
      });
      continue;
    }
    if (!linea.startsWith("[contexto débil")) {
      recuerdos.push({
        id: siguienteId("recuerdo"),
        tipo: "recuerdo",
        fuente: "mente-esme",
        fecha: "sin-fecha",
        texto: sanearContenidoXml(sinVinieta),
        categoria: categoriaActual,
      });
    }
  }

  return { recuerdos, ids };
}

/**
 * Formatea un bloque `<memoria_esme>` quirúrgico listo para inyectar en `sistema` de cualquier motor.
 * Garantiza estrictamente `< 1.500` fichas y procedencia explícita (`fuente` y `fecha`) en cada línea.
 */
export function formatearBloqueMemoria(
  recuerdos: readonly RecuerdoMente[],
  opciones: {
    readonly consulta?: string;
    readonly motor?: string;
    readonly maxFichas?: number;
    readonly maxChars?: number;
  } = {},
): { readonly bloque: string; readonly incluidos: readonly RecuerdoMente[]; readonly ids: readonly string[]; readonly fichasEstimadas: number } {
  if (recuerdos.length === 0) {
    return { bloque: "", incluidos: [], ids: [], fichasEstimadas: 0 };
  }

  const maxFichas = Math.max(32, Math.min(MAX_FICHAS_BLOQUE, Math.floor(opciones.maxFichas ?? MAX_FICHAS_BLOQUE)));
  const maxChars = Math.max(128, Math.min(MAX_CHARS_BLOQUE, maxFichas * 4, Math.floor(opciones.maxChars ?? MAX_CHARS_BLOQUE)));

  const cierre = "</memoria_esme>";
  const pieFijo = `\n${cierre}`;
  const baseTagLen = "<memoria_esme>\n".length + pieFijo.length;
  // Reservamos siempre al menos la mitad de `maxChars` para el cuerpo, acotando los atributos YA escapados
  const presupuestoAtributos = Math.max(0, Math.min(160, Math.floor(maxChars * 0.4) - baseTagLen));

  let attrs = "";
  let restanteAttr = presupuestoAtributos;
  if (opciones.consulta && restanteAttr > 14) {
    const envoltorio = ' consulta=""'.length;
    const esc = escaparAtributoAcotado(opciones.consulta, Math.min(90, restanteAttr - envoltorio));
    if (esc) {
      const trozo = ` consulta="${esc}"`;
      attrs += trozo;
      restanteAttr -= trozo.length;
    }
  }
  if (opciones.motor && restanteAttr > 10) {
    const envoltorio = ' motor=""'.length;
    const esc = escaparAtributoAcotado(opciones.motor, Math.min(32, restanteAttr - envoltorio));
    if (esc) {
      attrs += ` motor="${esc}"`;
    }
  }

  const apertura = `<memoria_esme${attrs}>`;
  const cabeceraFija = `${apertura}\n`;
  const espacioCuerpo = maxChars - cabeceraFija.length - pieFijo.length;
  if (espacioCuerpo < 24) {
    return { bloque: "", incluidos: [], ids: [], fichasEstimadas: 0 };
  }

  const lineas: string[] = [];
  const incluidos: RecuerdoMente[] = [];
  const ids: string[] = [];
  let usado = 0;

  for (const r of recuerdos) {
    const tipo = cortarPorPalabras(sanearContenidoXml(r.tipo || r.categoria || "recuerdo") || "recuerdo", 24);
    const fuente = cortarPorPalabras(sanearContenidoXml(r.fuente || "desconocido") || "desconocido", 48);
    const fecha = cortarPorPalabras(sanearContenidoXml(r.fecha || "sin-fecha") || "sin-fecha", 16);
    const texto = sanearContenidoXml(r.texto);
    if (!texto) continue;

    const prefijo = `- [${tipo} | fuente=${fuente} | fecha=${fecha}] `;
    const textoAcotado = cortarPorPalabras(texto, 420);
    const linea = prefijo + textoAcotado;
    const sep = lineas.length > 0 ? 1 : 0;

    if (usado + sep + linea.length <= espacioCuerpo) {
      lineas.push(linea);
      incluidos.push({ ...r, tipo, fuente, fecha, texto: textoAcotado });
      if (r.id && !r.id.startsWith("mem-") && !r.id.startsWith("ep:") && !r.id.startsWith("ep-") && !ids.includes(r.id)) {
        ids.push(r.id);
      }
      usado += sep + linea.length;
    } else {
      const disponible = espacioCuerpo - usado - sep - prefijo.length;
      if (disponible >= 16) {
        const recortado = cortarPorPalabras(texto, disponible);
        const lineaRecortada = prefijo + recortado;
        if (usado + sep + lineaRecortada.length <= espacioCuerpo) {
          lineas.push(lineaRecortada);
          incluidos.push({ ...r, tipo, fuente, fecha, texto: recortado });
          if (r.id && !r.id.startsWith("mem-") && !r.id.startsWith("ep:") && !r.id.startsWith("ep-") && !ids.includes(r.id)) {
            ids.push(r.id);
          }
        }
      }
      break;
    }
  }

  if (lineas.length === 0) {
    return { bloque: "", incluidos: [], ids: [], fichasEstimadas: 0 };
  }

  const bloque = `${cabeceraFija}${lineas.join("\n")}${pieFijo}`;
  return {
    bloque,
    incluidos,
    ids,
    fichasEstimadas: estimarFichas(bloque),
  };
}

/**
 * Inyecta el bloque `<memoria_esme>` en el prompt de sistema de cualquier motor del harness
 * (Claude Code, OpenCode, Gemini) degradando sin cambios si el bloque está vacío.
 */
export function inyectarEnSistema(sistemaBase: string | undefined, bloqueMemoria: string): string {
  const base = (sistemaBase ?? "").trim();
  const bloque = (bloqueMemoria ?? "").trim();
  if (!bloque) return base;
  if (!base) return bloque;
  return `${base}\n\n${bloque}`;
}

interface RespuestaRecallHttp {
  readonly context?: string;
  readonly ids?: readonly string[];
  readonly tokens?: number;
  readonly abstained?: boolean;
  readonly items?: readonly {
    readonly id?: string;
    readonly categoria?: CategoriaRecuerdo;
    readonly tipo?: string;
    readonly autor?: string;
    readonly fuente?: string;
    readonly fecha?: string;
    readonly texto?: string;
  }[];
}

export class ClienteMente {
  private readonly opciones: OpcionesClienteMente;
  private mcpActivo: { readonly cliente: ClienteMcp; readonly hijo: ChildProcess } | null = null;
  private iniciandoMcp: Promise<{ readonly cliente: ClienteMcp; readonly hijo: ChildProcess }> | null = null;
  private hijoEnArranque: ChildProcess | null = null;
  private generacion = 0;
  private httpDescubierto: { readonly url: string; readonly token: string; readonly verificadoEn: number } | null = null;

  constructor(opciones: OpcionesClienteMente) {
    this.opciones = opciones;
  }

  /** PID del subproceso stdio MCP activo, si se lanzó alguno (`null` cuando reutiliza HTTP caliente). */
  pidProcesoMcp(): number | null {
    return this.mcpActivo?.hijo.pid ?? null;
  }

  /** Comprueba de forma rápida si la mente está viva y accesible (nunca lanza). */
  async estaDisponible(): Promise<boolean> {
    if (this.opciones.modo === "http") {
      return this.comprobarSaludHttp({ url: this.opciones.url, token: this.opciones.token });
    }
    const warm = await this.resolverHttpDescubierto();
    if (warm) return true;
    try {
      await this.asegurarMcp();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Obtiene un bloque `<memoria_esme>` quirúrgico (< 1.500 fichas, con fuente y fecha)
   * listo para inyectarse en `sistema`. Si se configuró `homeMente`, reutiliza primero el
   * servidor HTTP caliente anunciado en `.servidor.json` antes de lanzar un subproceso stdio.
   * Si la mente no está disponible o agota el timeout, degrada limpiamente devolviendo `bloque: ""`.
   */
  async obtenerBloqueSistema(consulta: ConsultaMemoria): Promise<ResultadoBloqueMemoria> {
    const textoConsulta = (consulta.consulta ?? "").trim();
    if (!textoConsulta) {
      const origenVacio = this.opciones.modo === "http" ? "http" : this.httpDescubierto ? "http" : "mcp";
      return { ok: true, disponible: true, bloque: "", recuerdos: [], ids: [], fichasEstimadas: 0, origen: origenVacio, motivo: "consulta vacía" };
    }

    const maxFichas = Math.max(64, Math.min(MAX_FICHAS_BLOQUE, Math.floor(consulta.maxFichas ?? MAX_FICHAS_BLOQUE)));
    const maxChars = Math.max(256, Math.min(MAX_CHARS_BLOQUE, maxFichas * 4, Math.floor(consulta.maxChars ?? MAX_CHARS_BLOQUE)));

    if (this.opciones.modo === "http") {
      return this.consultarHttp({ url: this.opciones.url, token: this.opciones.token }, textoConsulta, consulta, maxFichas, maxChars);
    }

    const warm = await this.resolverHttpDescubierto();
    if (warm) {
      const rHttp = await this.consultarHttp(warm, textoConsulta, consulta, maxFichas, maxChars);
      if (rHttp.ok) return rHttp;
      // Si el servidor caliente se cayó a mitad, limpiamos caché y hacemos fallback limpio a stdio MCP
      this.httpDescubierto = null;
    }

    return this.consultarMcp(textoConsulta, consulta, maxFichas, maxChars);
  }

  /** Guarda un recuerdo/decisión en la mente con degradación limpia si no está disponible. */
  async recordar(datos: {
    readonly texto: string;
    readonly tipo?: string;
    readonly tema?: string;
    readonly carpeta?: string;
    readonly fuente?: string;
    readonly vence?: string;
  }): Promise<ResultadoGuardarRecuerdo> {
    const texto = (datos.texto ?? "").trim();
    if (!texto) {
      return { ok: false, disponible: true, motivo: "texto vacío" };
    }

    const destinoHttp = this.opciones.modo === "http"
      ? { url: this.opciones.url, token: this.opciones.token }
      : await this.resolverHttpDescubierto();

    if (destinoHttp) {
      const rHttp = await this.recordarHttp(destinoHttp, texto, datos);
      if (rHttp.ok || rHttp.disponible || this.opciones.modo === "http") {
        return rHttp;
      }
      this.httpDescubierto = null;
    }

    try {
      const { cliente } = await this.asegurarMcp();
      const timeoutMs = this.opciones.timeoutMs ?? TIMEOUT_MCP_POR_DEFECTO_MS;
      const r = await cliente.llamar("remember", {
        text: texto,
        kind: datos.tipo ?? "note",
        tema: datos.tema ?? "",
        proyecto: datos.carpeta ?? "",
        vence: datos.vence ?? "",
      }, timeoutMs);
      if (!r.ok || r.texto.startsWith("rechazado:")) {
        return { ok: false, disponible: true, detalle: r.texto, motivo: r.texto };
      }
      const id = r.texto.split(/\s+·\s+/)[0]?.trim();
      return { ok: true, disponible: true, id, detalle: r.texto };
    } catch (e) {
      await this.cerrarMcpSilencioso();
      return { ok: false, disponible: false, motivo: this.motivoError(e) };
    }
  }

  /** Envía señal de utilidad de los recuerdos recuperados (nunca lanza). */
  async darFeedback(datos: {
    readonly ids: readonly string[];
    readonly util: boolean;
    readonly consulta: string;
    readonly motor?: string;
  }): Promise<ResultadoFeedbackMemoria> {
    if (datos.ids.length === 0) return { ok: true, disponible: true };

    const destinoHttp = this.opciones.modo === "http"
      ? { url: this.opciones.url, token: this.opciones.token }
      : await this.resolverHttpDescubierto();

    if (destinoHttp) {
      const rHttp = await this.darFeedbackHttp(destinoHttp, datos);
      if (rHttp.ok || rHttp.disponible || this.opciones.modo === "http") {
        return rHttp;
      }
      this.httpDescubierto = null;
    }

    try {
      const { cliente } = await this.asegurarMcp();
      const timeoutMs = this.opciones.timeoutMs ?? TIMEOUT_MCP_POR_DEFECTO_MS;
      const r = await cliente.llamar("feedback", {
        ids: [...datos.ids],
        useful: datos.util,
        query: datos.consulta,
        ...(datos.motor ? { motor: datos.motor } : {}),
      }, timeoutMs);
      return { ok: r.ok && !r.texto.startsWith("error:"), disponible: true, ...(r.ok ? {} : { motivo: r.texto }) };
    } catch (e) {
      await this.cerrarMcpSilencioso();
      return { ok: false, disponible: false, motivo: this.motivoError(e) };
    }
  }

  async cerrar(): Promise<void> {
    this.httpDescubierto = null;
    await this.cerrarMcpSilencioso();
  }

  private async resolverHttpDescubierto(): Promise<{ readonly url: string; readonly token: string } | null> {
    if (this.opciones.modo === "http") return { url: this.opciones.url, token: this.opciones.token };
    const homeMente = this.opciones.homeMente;
    if (!homeMente) return null;

    const info = descubrirServidorMente(homeMente);
    if (!info) {
      this.httpDescubierto = null;
      return null;
    }
    const ahora = Date.now();
    if (
      this.httpDescubierto &&
      this.httpDescubierto.url === info.url &&
      this.httpDescubierto.token === info.token &&
      ahora - this.httpDescubierto.verificadoEn < 5_000
    ) {
      return { url: this.httpDescubierto.url, token: this.httpDescubierto.token };
    }
    const sano = await this.comprobarSaludHttp({ url: info.url, token: info.token }, Math.min(this.opciones.timeoutMs ?? 1_500, 1_500));
    if (!sano) {
      this.httpDescubierto = null;
      return null;
    }
    this.httpDescubierto = { url: info.url, token: info.token, verificadoEn: ahora };
    return { url: info.url, token: info.token };
  }

  private async comprobarSaludHttp(
    destino: { readonly url: string; readonly token: string },
    timeoutOverrideMs?: number,
  ): Promise<boolean> {
    try {
      const res = await this.fetchHttpDestino(destino, "/health", { method: "GET" }, timeoutOverrideMs);
      if (!res.ok) return false;
      const body = (await res.json()) as { ok?: boolean };
      return body.ok === true;
    } catch {
      return false;
    }
  }

  private fuenteMcpCliente(): string {
    const crudo = (this.opciones.cliente ?? "esme-harness").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-._]+|[-._]+$/g, "").slice(0, 36);
    return crudo ? `mcp:${crudo}` : "mcp";
  }

  private async recordarHttp(
    destino: { readonly url: string; readonly token: string },
    texto: string,
    datos: {
      readonly tipo?: string;
      readonly tema?: string;
      readonly carpeta?: string;
      readonly fuente?: string;
      readonly vence?: string;
    },
  ): Promise<ResultadoGuardarRecuerdo> {
    try {
      const res = await this.fetchHttpDestino(destino, "/remember", {
        method: "POST",
        body: JSON.stringify({
          text: texto,
          kind: datos.tipo ?? "note",
          tema: datos.tema,
          carpeta: datos.carpeta,
          fuente: datos.fuente ?? this.fuenteMcpCliente(),
          origen_mcp: true,
          vence: datos.vence,
        }),
      });
      if (!res.ok) {
        return { ok: false, disponible: res.status < 500, motivo: `HTTP ${res.status}` };
      }
      const body = (await res.json()) as { id?: string; error?: string };
      if (body.error) return { ok: false, disponible: true, motivo: body.error };
      return { ok: true, disponible: true, id: body.id };
    } catch (e) {
      return { ok: false, disponible: false, motivo: this.motivoError(e) };
    }
  }

  private async darFeedbackHttp(
    destino: { readonly url: string; readonly token: string },
    datos: {
      readonly ids: readonly string[];
      readonly util: boolean;
      readonly consulta: string;
      readonly motor?: string;
    },
  ): Promise<ResultadoFeedbackMemoria> {
    try {
      const res = await this.fetchHttpDestino(destino, "/feedback", {
        method: "POST",
        body: JSON.stringify({
          ids: datos.ids,
          useful: datos.util,
          query: datos.consulta,
          motor: datos.motor,
        }),
      });
      return { ok: res.ok, disponible: res.status < 500, ...(res.ok ? {} : { motivo: `HTTP ${res.status}` }) };
    } catch (e) {
      return { ok: false, disponible: false, motivo: this.motivoError(e) };
    }
  }

  private async consultarHttp(
    destino: { readonly url: string; readonly token: string },
    textoConsulta: string,
    consulta: ConsultaMemoria,
    maxFichas: number,
    maxChars: number,
  ): Promise<ResultadoBloqueMemoria> {
    try {
      const res = await this.fetchHttpDestino(destino, "/recall", {
        method: "POST",
        body: JSON.stringify({
          query: textoConsulta,
          budget: maxFichas,
          compact: true,
          max_chars: maxChars,
          motor: consulta.motor,
          carpeta: consulta.carpeta,
          tarea: consulta.tarea,
          who: this.opciones.cliente ?? "esme-harness",
        }),
      });
      if (!res.ok) {
        return {
          ok: false,
          disponible: false,
          bloque: "",
          recuerdos: [],
          ids: [],
          fichasEstimadas: 0,
          origen: "degradado",
          motivo: `daimon serve respondió HTTP ${res.status}`,
        };
      }
      const body = (await res.json()) as RespuestaRecallHttp;
      let recuerdos: RecuerdoMente[];
      let idsBase: readonly string[] = Array.isArray(body.ids) ? body.ids : [];

      if (Array.isArray(body.items) && body.items.length > 0) {
        recuerdos = body.items
          .filter((it) => typeof it.texto === "string" && it.texto.trim().length > 0)
          .map((it, idx) => ({
            id: it.id || idsBase[idx] || `mem-${idx + 1}`,
            texto: it.texto ?? "",
            tipo: it.tipo || it.categoria || "recuerdo",
            fuente: it.autor || it.fuente || "mente-esme",
            fecha: it.fecha || "sin-fecha",
            categoria: it.categoria,
          }));
      } else {
        const parsed = parsearRecuerdosTexto(body.context ?? "", idsBase);
        recuerdos = parsed.recuerdos;
        idsBase = parsed.ids;
      }

      const formateado = formatearBloqueMemoria(recuerdos, {
        consulta: textoConsulta,
        motor: consulta.motor,
        maxFichas,
        maxChars,
      });

      return {
        ok: true,
        disponible: true,
        bloque: formateado.bloque,
        recuerdos: formateado.incluidos,
        ids: formateado.ids.length > 0 ? formateado.ids : [...idsBase],
        fichasEstimadas: formateado.fichasEstimadas,
        origen: "http",
      };
    } catch (e) {
      return {
        ok: false,
        disponible: false,
        bloque: "",
        recuerdos: [],
        ids: [],
        fichasEstimadas: 0,
        origen: "degradado",
        motivo: this.motivoError(e),
      };
    }
  }

  private async consultarMcp(
    textoConsulta: string,
    consulta: ConsultaMemoria,
    maxFichas: number,
    maxChars: number,
  ): Promise<ResultadoBloqueMemoria> {
    if (this.opciones.modo === "http") {
      return { ok: false, disponible: false, bloque: "", recuerdos: [], ids: [], fichasEstimadas: 0, origen: "degradado", motivo: "modo inválido" };
    }
    const timeoutMs = this.opciones.timeoutMs ?? TIMEOUT_MCP_POR_DEFECTO_MS;
    try {
      const { cliente } = await this.asegurarMcp();
      const r = await cliente.llamar("recall", {
        query: textoConsulta,
        budget: maxFichas,
        compact: true,
        max_chars: maxChars,
        ...(consulta.motor ? { motor: consulta.motor } : {}),
        ...(consulta.carpeta ? { proyecto: consulta.carpeta } : {}),
      }, timeoutMs);

      if (!r.ok) {
        return {
          ok: false,
          disponible: false,
          bloque: "",
          recuerdos: [],
          ids: [],
          fichasEstimadas: 0,
          origen: "degradado",
          motivo: r.texto || "error en herramienta MCP recall",
        };
      }

      const parsed = parsearRecuerdosTexto(r.texto);
      const formateado = formatearBloqueMemoria(parsed.recuerdos, {
        consulta: textoConsulta,
        motor: consulta.motor,
        maxFichas,
        maxChars,
      });

      return {
        ok: true,
        disponible: true,
        bloque: formateado.bloque,
        recuerdos: formateado.incluidos,
        ids: formateado.ids.length > 0 ? formateado.ids : parsed.ids,
        fichasEstimadas: formateado.fichasEstimadas,
        origen: "mcp",
      };
    } catch (e) {
      await this.cerrarMcpSilencioso();
      return {
        ok: false,
        disponible: false,
        bloque: "",
        recuerdos: [],
        ids: [],
        fichasEstimadas: 0,
        origen: "degradado",
        motivo: this.motivoError(e),
      };
    }
  }

  private async fetchHttpDestino(
    destino: { readonly url: string; readonly token: string },
    ruta: string,
    init: RequestInit,
    timeoutOverrideMs?: number,
  ): Promise<Response> {
    const fetchFn = this.opciones.fetchImpl ?? fetch;
    const base = destino.url.replace(/\/+$/, "");
    const timeoutMs = timeoutOverrideMs ?? this.opciones.timeoutMs ?? TIMEOUT_HTTP_POR_DEFECTO_MS;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error(`timeout tras ${timeoutMs} ms`)), timeoutMs);
    try {
      return await fetchFn(`${base}${ruta}`, {
        ...init,
        redirect: "error",
        signal: ctrl.signal,
        headers: {
          authorization: `Bearer ${destino.token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async asegurarMcp(): Promise<{ readonly cliente: ClienteMcp; readonly hijo: ChildProcess }> {
    if (this.opciones.modo === "http") throw new Error("cliente está en modo HTTP exclusivo");
    if (this.mcpActivo && this.mcpActivo.hijo.exitCode === null && !this.mcpActivo.hijo.killed) {
      return this.mcpActivo;
    }
    if (this.iniciandoMcp) return this.iniciandoMcp;

    const opts = this.opciones;
    const timeoutMs = opts.timeoutMs ?? TIMEOUT_MCP_POR_DEFECTO_MS;
    const maxChars = Math.min(MAX_CHARS_BLOQUE, opts.maxChars ?? MAX_CHARS_BLOQUE);
    const comando = opts.comando ?? "daimon";
    const rutaHome = (opts.modo === "mcp" ? opts.home : undefined) ?? opts.homeMente;
    const args = opts.args
      ? [...opts.args]
      : [
          "serve-mcp",
          ...(rutaHome ? ["--home", rutaHome] : []),
          "--compacto",
          "--max-chars",
          String(maxChars),
        ];

    const gen = this.generacion;
    this.iniciandoMcp = (async () => {
      const hijo = spawn(comando, args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: opts.env ? { ...process.env, ...opts.env } : process.env,
      });
      this.hijoEnArranque = hijo;

      const cerrarProceso = async (): Promise<void> => {
        if (hijo.exitCode === null && !hijo.killed) {
          hijo.kill("SIGTERM");
          await new Promise<void>((res) => {
            const t = setTimeout(() => {
              if (hijo.exitCode === null) hijo.kill("SIGKILL");
              res();
            }, 1_500);
            hijo.once("close", () => {
              clearTimeout(t);
              res();
            });
          });
        }
      };

      const transporte = transporteStdio(hijo, cerrarProceso);
      const cliente = new ClienteMcp(transporte, timeoutMs);
      try {
        await cliente.iniciar();
        if (gen !== this.generacion) {
          await cerrarProceso();
          throw new Error("cliente cerrado durante el arranque");
        }
        this.mcpActivo = { cliente, hijo };
        hijo.once("close", () => {
          if (this.mcpActivo?.hijo === hijo) this.mcpActivo = null;
        });
        return this.mcpActivo;
      } catch (e) {
        await cerrarProceso();
        throw e;
      } finally {
        if (this.hijoEnArranque === hijo) this.hijoEnArranque = null;
        this.iniciandoMcp = null;
      }
    })();

    return this.iniciandoMcp;
  }

  private async cerrarMcpSilencioso(): Promise<void> {
    this.generacion++;
    const enArranque = this.hijoEnArranque;
    if (enArranque && enArranque.exitCode === null && !enArranque.killed) {
      try {
        enArranque.kill("SIGTERM");
      } catch {
        // ignorar
      }
    }
    const promesaArranque = this.iniciandoMcp;
    if (promesaArranque) {
      await promesaArranque.catch(() => undefined);
    }
    const activo = this.mcpActivo;
    this.mcpActivo = null;
    if (!activo) return;
    try {
      await activo.cliente.cerrar();
    } catch {
      // degradación limpia al cerrar
    }
  }

  private motivoError(e: unknown): string {
    if (e instanceof Error) return e.message;
    return String(e);
  }
}

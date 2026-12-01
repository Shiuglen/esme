// Puente Estático Endurecido para Esme Estudio v3 (`/estudio` y `/assets/*` sobre loopback estricto `127.0.0.1`).
// Garantías de seguridad fail-closed:
//  - Solo atiende métodos `GET` y `HEAD` (`405` para cualquier otro método).
//  - Verifica `Host` y `Origin` de bucle local + `Sec-Fetch-Site` (bloquea DNS rebinding y peticiones cross-site -> `403`).
//  - Rechaza path traversal (`..`, `.`, `%2e`, `%2f`, `%5c`, `\`, NUL, controles, doble codificación, dotfiles `.env`/`.git`).
//  - Comprueba cada directorio ancestro con `lstat` (0 symlinks) y abre el archivo final con `O_RDONLY | O_NOFOLLOW`
//    leyendo desde el descriptor abierto (inmune a TOCTOU) y verificando `realpath` dentro de `dirDist`.
//  - Emite CSP estricta (`script-src 'self'`, 0 `'unsafe-eval'`, 0 red externa), `nosniff`, `DENY` y `same-origin`.
import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CSP_ESTUDIO_V3 =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

const MAX_RUTA_URL = 256;
const MAX_BYTES_ASSET = 16 * 1024 * 1024; // 16 MiB máximo por archivo estático
const CONTROLES_URL = /[\x00-\x1f\x7f]/;
const ENCODING_PELIGROSO = /%(?:00|2e|2f|5c|25(?:2e|2f|5c|00))/i;
const SEGMENTO_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

const MIME_PERMITIDOS: Readonly<Record<string, string>> = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
});

const HOSTS_BUCLE_ESTUDIO = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface ResultadoValidacionRutaEstudio {
  readonly ok: boolean;
  readonly rutaRelativa?: string;
  readonly mime?: string;
  readonly esHtml?: boolean;
  readonly codigoHttp?: 400 | 403 | 404;
  readonly motivo?: string;
}

export interface ResultadoLecturaAssetEstudio {
  readonly ok: boolean;
  readonly contenido?: Buffer;
  readonly mime?: string;
  readonly esHtml?: boolean;
  readonly bytes?: number;
  readonly codigoHttp?: 400 | 403 | 404 | 413 | 500;
  readonly motivo?: string;
}

export interface OpcionesPuenteEstudioV3 {
  /** Carpeta `dist/` compilada de `nueva/esme` (por defecto `../../esme/dist` relativo al módulo). */
  readonly dirDist?: string;
  /** Prefijo de montaje público (por defecto `"/estudio"`). */
  readonly prefijo?: string;
  /** Permite también servir `/assets/*` en raíz para compatibilidad con bundles Vite `base: "/"`. */
  readonly permitirAssetsRaiz?: boolean;
  /** Si es `true`, sirve `studio.html` también en la raíz `/` además de `/estudio`. */
  readonly servirRaiz?: boolean;
}

export interface ServidorEstudioV3Escuchando {
  readonly puerto: number;
  readonly host: "127.0.0.1";
  readonly url: string;
  readonly dirDist: string;
  readonly cerrar: () => Promise<void>;
}

/** Ruta por defecto a `nueva/esme/dist` resuelta respecto a este módulo. */
export function rutaDistEstudioPorDefecto(): string {
  const aqui = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(aqui, "../../../esme/dist");
}

function esPuertoValidoEstudio(puertoStr: string): boolean {
  if (!/^[1-9]\d{0,4}$/.test(puertoStr)) return false;
  const p = Number.parseInt(puertoStr, 10);
  return Number.isInteger(p) && p >= 1 && p <= 65535;
}

/** Valida fail-closed la cabecera `Host` asegurando bucle local estricto y puerto `1..65535` sin ceros iniciales. */
export function esHostBucleEstudio(hostHeader: string | undefined): boolean {
  if (!hostHeader || typeof hostHeader !== "string") return false;
  const limpio = hostHeader.trim().toLowerCase();
  if (!limpio || limpio.length > 128 || CONTROLES_URL.test(limpio) || limpio.includes("@") || limpio.includes("/")) {
    return false;
  }
  if (limpio.startsWith("[::1]")) {
    const resto = limpio.slice(5);
    if (resto === "") return true;
    return resto.startsWith(":") && esPuertoValidoEstudio(resto.slice(1));
  }
  const idx = limpio.indexOf(":");
  const soloHost = idx >= 0 ? limpio.slice(0, idx) : limpio;
  const puertoStr = idx >= 0 ? limpio.slice(idx + 1) : "";
  if (!HOSTS_BUCLE_ESTUDIO.has(soloHost)) return false;
  if (idx >= 0 && !esPuertoValidoEstudio(puertoStr)) return false;
  return true;
}

/** Valida fail-closed la cabecera `Origin` (si se envía) permitiendo solo orígenes `http://` exactos en bucle local. */
export function esOrigenBucleEstudio(originHeader: string | undefined): boolean {
  if (originHeader === undefined) return true;
  if (typeof originHeader !== "string") return false;
  const limpio = originHeader.trim();
  if (!limpio || limpio === "null" || limpio.length > 160 || CONTROLES_URL.test(limpio)) return false;
  try {
    const u = new URL(limpio);
    if (u.protocol !== "http:") return false;
    if (u.username || u.password) return false;
    // Exige coincidencia exacta con `u.origin` (bloquea rutas, query, fragmentos, barra final y alias octales/hex)
    if (u.origin.toLowerCase() !== limpio.toLowerCase()) return false;
    if (!HOSTS_BUCLE_ESTUDIO.has(u.hostname.toLowerCase())) return false;
    if (u.port !== "" && !esPuertoValidoEstudio(u.port)) return false;
    return true;
  } catch {
    return false;
  }
}

function cabecerasSeguridadEstudio(
  mime: string,
  esHtml: boolean,
  bytes: number,
  extra?: Readonly<Record<string, string>>,
): Record<string, string> {
  return {
    "Content-Type": mime,
    "Content-Length": String(bytes),
    "Content-Security-Policy": CSP_ESTUDIO_V3,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=()",
    "Cache-Control": esHtml ? "no-store" : "private, max-age=300",
    ...extra,
  };
}

/**
 * Valida y traduce una ruta URL solicitada hacia una ruta relativa segura dentro de `dist/`.
 * Bloquea path traversal (`..`, `.`), barras invertidas, bytes de control, doble codificación,
 * dotfiles (`.env`, `.git`) y extensiones fuera de la lista blanca estática.
 */
export function validarRutaRelativaEstudio(
  urlCruda: string,
  opciones: { readonly prefijo?: string; readonly permitirAssetsRaiz?: boolean; readonly servirRaiz?: boolean } = {},
): ResultadoValidacionRutaEstudio {
  const prefijoRaw = (opciones.prefijo ?? "/estudio").replace(/\/+$/, "") || "/estudio";
  const permitirAssetsRaiz = opciones.permitirAssetsRaiz !== false;
  const servirRaiz = opciones.servirRaiz === true;

  if (typeof urlCruda !== "string" || urlCruda.length === 0 || urlCruda.length > MAX_RUTA_URL) {
    return { ok: false, codigoHttp: 400, motivo: "URL vacía o excede longitud máxima" };
  }
  if (CONTROLES_URL.test(urlCruda) || urlCruda.includes("\\") || urlCruda.includes("#")) {
    return { ok: false, codigoHttp: 400, motivo: "URL con caracteres prohibidos (control, backslash o fragmento)" };
  }

  const sinQuery = urlCruda.split("?", 1)[0] ?? "";
  if (ENCODING_PELIGROSO.test(sinQuery)) {
    return { ok: false, codigoHttp: 400, motivo: "codificación peligrosa rechazada (traversal/NUL)" };
  }

  let decodificada: string;
  try {
    decodificada = decodeURIComponent(sinQuery);
  } catch {
    return { ok: false, codigoHttp: 400, motivo: "codificación URI malformada" };
  }

  if (
    !decodificada.startsWith("/") ||
    CONTROLES_URL.test(decodificada) ||
    decodificada.includes("\\") ||
    decodificada.includes("//") ||
    decodificada.includes("..") ||
    ENCODING_PELIGROSO.test(decodificada)
  ) {
    return { ok: false, codigoHttp: 400, motivo: "ruta rechazada por normalización anti-traversal" };
  }

  // Entrada principal `/estudio`, `/estudio/`, `/estudio/studio.html` (y `/` si `servirRaiz: true`)
  if (
    decodificada === prefijoRaw ||
    decodificada === `${prefijoRaw}/` ||
    decodificada === `${prefijoRaw}/studio.html` ||
    (servirRaiz && (decodificada === "/" || decodificada === "/studio.html"))
  ) {
    return {
      ok: true,
      rutaRelativa: "studio.html",
      mime: MIME_PERMITIDOS[".html"]!,
      esHtml: true,
    };
  }

  // Subrutas estáticas bajo `/estudio/assets/...` o `/assets/...`
  let restoRelativo: string | null = null;
  if (decodificada.startsWith(`${prefijoRaw}/assets/`)) {
    restoRelativo = `assets/${decodificada.slice(`${prefijoRaw}/assets/`.length)}`;
  } else if (permitirAssetsRaiz && decodificada.startsWith("/assets/")) {
    restoRelativo = `assets/${decodificada.slice("/assets/".length)}`;
  } else if (decodificada.startsWith(`${prefijoRaw}/`)) {
    // Cualquier otra subruta bajo /estudio/ que no sea studio.html ni assets/* se rechaza fail-closed
    return { ok: false, codigoHttp: 404, motivo: "recurso no encontrado bajo /estudio" };
  } else {
    return { ok: false, codigoHttp: 404, motivo: "ruta fuera del ámbito de /estudio" };
  }

  const segmentos = restoRelativo.split("/");
  if (segmentos.length < 2 || segmentos.length > 6) {
    return { ok: false, codigoHttp: 400, motivo: "profundidad de asset inválida" };
  }
  for (const seg of segmentos) {
    if (!seg || seg === "." || seg === ".." || seg.startsWith(".") || !SEGMENTO_SEGURO.test(seg)) {
      return { ok: false, codigoHttp: 400, motivo: `segmento de ruta rechazado: ${seg}` };
    }
  }

  const ext = path.extname(segmentos[segmentos.length - 1]!).toLowerCase();
  const mime = MIME_PERMITIDOS[ext];
  if (!mime || ext === ".html") {
    return { ok: false, codigoHttp: 403, motivo: `extensión de asset no permitida: ${ext || "(sin extensión)"}` };
  }

  return {
    ok: true,
    rutaRelativa: segmentos.join("/"),
    mime,
    esHtml: false,
  };
}

/**
 * Resuelve y lee un archivo estático dentro de `dirDist` garantizando:
 *  - 0 escapes fuera de `realpath(dirDist)`
 *  - 0 symlinks en ningún directorio ancestro (`lstat`) ni en el archivo destino (`O_NOFOLLOW`)
 *  - Lectura directa sobre el descriptor abierto (`fd.readFile()`, inmune a TOCTOU)
 *  - Límite estricto de tamaño `MAX_BYTES_ASSET`
 */
export async function leerArchivoEstudioSeguro(
  dirDist: string,
  rutaRelativa: string,
  mime: string,
  esHtml: boolean,
): Promise<ResultadoLecturaAssetEstudio> {
  let raizReal: string;
  try {
    const stDistOriginal = await lstat(dirDist);
    if (stDistOriginal.isSymbolicLink() || !stDistOriginal.isDirectory()) {
      return { ok: false, codigoHttp: 403, motivo: "dirDist symlink o no directorio rechazado fail-closed" };
    }
    raizReal = await realpath(dirDist);
    const stRaiz = await lstat(raizReal);
    if (stRaiz.isSymbolicLink() || !stRaiz.isDirectory()) {
      return { ok: false, codigoHttp: 403, motivo: "dirDist real no es un directorio seguro" };
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ok: false,
      codigoHttp: code === "ENOENT" ? 404 : 403,
      motivo: "build de Esme Estudio v3 no disponible en dirDist",
    };
  }

  const segmentos = rutaRelativa.split("/");
  let cursor = raizReal;
  for (let i = 0; i < segmentos.length; i += 1) {
    const seg = segmentos[i]!;
    if (!seg || seg === "." || seg === ".." || seg.startsWith(".") || !SEGMENTO_SEGURO.test(seg)) {
      return { ok: false, codigoHttp: 400, motivo: "segmento inválido al resolver archivo" };
    }
    cursor = path.join(cursor, seg);
    if (i < segmentos.length - 1) {
      try {
        const stDir = await lstat(cursor);
        if (stDir.isSymbolicLink() || !stDir.isDirectory()) {
          return { ok: false, codigoHttp: 403, motivo: "directorio intermedio inseguro o symlink rechazado" };
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        return { ok: false, codigoHttp: code === "ENOENT" ? 404 : 403, motivo: "directorio de asset no disponible" };
      }
    }
  }

  // Doble comprobación léxica de confinamiento antes de abrir con O_NOFOLLOW
  const resuelta = path.resolve(cursor);
  if (!resuelta.startsWith(`${raizReal}${path.sep}`)) {
    return { ok: false, codigoHttp: 403, motivo: "escape fuera de dirDist bloqueado" };
  }

  const flags = fsConstants.O_RDONLY | (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(resuelta, flags);
    const st = await handle.stat();
    if (!st.isFile()) {
      return { ok: false, codigoHttp: 403, motivo: "objetivo no es un archivo regular" };
    }
    if (st.size > MAX_BYTES_ASSET) {
      return { ok: false, codigoHttp: 413, motivo: "asset excede tamaño máximo permitido" };
    }
    // Verifica también realpath del destino confirmado dentro de raizReal
    const destinoReal = await realpath(resuelta);
    if (!destinoReal.startsWith(`${raizReal}${path.sep}`)) {
      return { ok: false, codigoHttp: 403, motivo: "symlink/escape fuera de dirDist bloqueado" };
    }
    const contenido = await handle.readFile();
    if (contenido.byteLength > MAX_BYTES_ASSET) {
      return { ok: false, codigoHttp: 413, motivo: "asset excede tamaño máximo permitido tras lectura" };
    }
    return {
      ok: true,
      contenido,
      mime,
      esHtml,
      bytes: contenido.byteLength,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP" || code === "EACCES" || code === "EPERM") {
      return { ok: false, codigoHttp: 403, motivo: "symlink o acceso prohibido bloqueado por O_NOFOLLOW" };
    }
    if (code === "ENOENT" || code === "ENOTDIR") {
      return { ok: false, codigoHttp: 404, motivo: "asset no encontrado" };
    }
    return { ok: false, codigoHttp: 500, motivo: "error leyendo asset estático" };
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        /* ignorar cierre */
      }
    }
  }
}

function responderErrorEstudio(
  res: http.ServerResponse,
  codigo: number,
  mensaje: string,
  extra?: Readonly<Record<string, string>>,
): void {
  const cuerpo = Buffer.from(`${JSON.stringify({ ok: false, error: mensaje })}\n`, "utf8");
  res.writeHead(codigo, cabecerasSeguridadEstudio("application/json; charset=utf-8", true, cuerpo.byteLength, extra));
  res.end(cuerpo);
}

/**
 * Crea un manejador HTTP endurecido para montar Esme Estudio v3 (`/estudio` + `/assets/*`)
 * sobre el servidor loopback de Esme. Devuelve `true` si atendió la petición o `false` si no le corresponde.
 */
export function crearManejadorEstudioV3(
  opciones: OpcionesPuenteEstudioV3 = {},
): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<boolean> {
  const dirDist = path.resolve(opciones.dirDist ?? rutaDistEstudioPorDefecto());
  const prefijo = (opciones.prefijo ?? "/estudio").replace(/\/+$/, "") || "/estudio";
  const permitirAssetsRaiz = opciones.permitirAssetsRaiz !== false;
  const servirRaiz = opciones.servirRaiz === true;

  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> => {
    const urlCruda = req.url ?? "";
    const sinQuery = urlCruda.split("?", 1)[0] ?? "";
    const corresponde =
      sinQuery === prefijo ||
      sinQuery.startsWith(`${prefijo}/`) ||
      (servirRaiz && (sinQuery === "/" || sinQuery === "/studio.html")) ||
      (permitirAssetsRaiz && sinQuery.startsWith("/assets/"));
    if (!corresponde) return false;

    // 1. Defensa contra DNS rebinding y peticiones cross-site
    if (!esHostBucleEstudio(req.headers.host)) {
      responderErrorEstudio(res, 403, "Host no permitido: solo bucle local");
      return true;
    }
    if (!esOrigenBucleEstudio(req.headers.origin)) {
      responderErrorEstudio(res, 403, "Origin no permitido: solo bucle local");
      return true;
    }
    const fetchSite = typeof req.headers["sec-fetch-site"] === "string" ? req.headers["sec-fetch-site"].toLowerCase() : "";
    if (fetchSite === "cross-site") {
      responderErrorEstudio(res, 403, "petición cross-site rechazada");
      return true;
    }

    // 2. Solo GET y HEAD
    const metodo = (req.method ?? "GET").toUpperCase();
    if (metodo !== "GET" && metodo !== "HEAD") {
      responderErrorEstudio(res, 405, `método no permitido en /estudio: ${metodo}`, { Allow: "GET, HEAD" });
      return true;
    }

    // 3. Validación de ruta anti-traversal
    const val = validarRutaRelativaEstudio(urlCruda, { prefijo, permitirAssetsRaiz, servirRaiz });
    if (!val.ok || !val.rutaRelativa || !val.mime) {
      responderErrorEstudio(res, val.codigoHttp ?? 400, val.motivo ?? "ruta inválida");
      return true;
    }

    // 4. Lectura confinada con O_NOFOLLOW
    const lectura = await leerArchivoEstudioSeguro(dirDist, val.rutaRelativa, val.mime, Boolean(val.esHtml));
    if (!lectura.ok || !lectura.contenido || !lectura.mime) {
      responderErrorEstudio(res, lectura.codigoHttp ?? 404, lectura.motivo ?? "recurso no disponible");
      return true;
    }

    res.writeHead(200, cabecerasSeguridadEstudio(lectura.mime, Boolean(lectura.esHtml), lectura.contenido.byteLength));
    if (metodo === "HEAD") {
      res.end();
    } else {
      res.end(lectura.contenido);
    }
    return true;
  };
}

/**
 * Arranca un servidor HTTP estricto en `127.0.0.1` sirviendo únicamente Esme Estudio v3 (`/estudio` + `/assets/*`).
 * Ideal para pruebas E2E en Chrome Headless y ejecución independiente sin exponer jamás interfaces de red externas.
 */
export async function iniciarServidorEstudioV3(
  opciones: OpcionesPuenteEstudioV3 & { readonly puerto?: number } = {},
): Promise<ServidorEstudioV3Escuchando> {
  const dirDist = path.resolve(opciones.dirDist ?? rutaDistEstudioPorDefecto());
  const prefijo = (opciones.prefijo ?? "/estudio").replace(/\/+$/, "") || "/estudio";
  const manejador = crearManejadorEstudioV3({
    dirDist,
    prefijo,
    permitirAssetsRaiz: opciones.permitirAssetsRaiz,
    servirRaiz: opciones.servirRaiz,
  });

  const server = http.createServer((req, res) => {
    void manejador(req, res).then((atendida) => {
      if (!atendida && !res.writableEnded) {
        responderErrorEstudio(res, 404, "ruta no encontrada");
      }
    }).catch(() => {
      if (!res.writableEnded) {
        responderErrorEstudio(res, 500, "error interno sirviendo estudio");
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opciones.puerto ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    await new Promise<void>((r) => server.close(() => r()));
    throw new Error("no se pudo obtener el puerto loopback de ServidorEstudioV3");
  }

  return {
    puerto: addr.port,
    host: "127.0.0.1",
    url: `http://127.0.0.1:${addr.port}${prefijo}`,
    dirDist,
    cerrar: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

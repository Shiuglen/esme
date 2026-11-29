// Comando vivo 1-clic `esme arrancar` (`npm run arrancar` / `bin/esme-arrancar.mjs`):
// Conecta EN VIVO el diagnóstico de primer minuto (`ejecutarArranque60s`), el `OrganismoEsme` unificado
// (`crearOrganismoEsme` + `crearAdaptadoresPortal`) y el servidor HTTP/WS/SSE (`PortalUniversal` v2 + `Cabina`).
// Garantías de seguridad fail-closed:
//  - Solo escucha en bucle local `127.0.0.1:<puerto>` (soporta `puerto: 0` efímero para pruebas).
//  - Valida `--datos` contra rutas prohibidas (`/`, `$HOME`, `/etc`, `/tmp`, `mente_v2`, `~/.ssh`, `~/rea`, symlinks)
//    y crea/asegura la carpeta con permisos `0700`.
//  - Escribe `<datos>/sesion.json` de forma atómica (`O_CREAT|O_EXCL|O_NOFOLLOW` + `fchmod 0600` + `fsync` + `rename`).
//  - JAMÁS imprime el token Bearer en stdout/stderr por defecto (salvo bandera explícita `--mostrar-url-token` con advertencia).
//  - Apagado limpio e idempotente (`SIGINT`/`SIGTERM` o `cerrar()`), cerrando servidor, PTYs y borrando `sesion.json`.
import "../adaptadores/pi/sin-telemetria.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { validarRutaSeguraEspacio } from "../espacio/proyectos.js";
import {
  crearAdaptadoresPortal,
  crearOrganismoEsme,
  ejecutarArranque60s,
  type InformeArranque60s,
  type OpcionesAdaptadorPortal,
  type OpcionesArranque60s,
  type OrganismoEsme,
} from "../organismo/index.js";
import {
  ServidorEsme,
  crearApiEstudioVivo,
  crearManejadorEstudioV3,
  esHostBucleEstudio,
  esOrigenBucleEstudio,
  escucharWs,
  fabricaPorDefecto,
  rutaDistEstudioPorDefecto,
  type ConectorMenteVivaV3,
  type ConectorNavegadorRealV3,
  type WsEscuchando,
} from "../servidor/index.js";
import {
  CSP_PORTAL_UNIVERSAL,
  redactarSecretosPortal,
  renderizarHtmlPortalUniversal,
} from "../servidor/portal-universal.js";
import { crearPuenteCasasReales, type PuenteCasasReales } from "../servidor/puente-casas-reales.js";

const CONTROLES_RUTA = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;
const CLAVES_PROTOTIPO_OPCIONES = new Set(["__proto__", "prototype", "constructor"]);
const RAICES_PROHIBIDAS_DIRECTAS = new Set([
  "/",
  "/tmp",
  "/var/tmp",
]);
const PREFIJOS_SISTEMA_PROHIBIDOS = [
  "/etc",
  "/usr",
  "/bin",
  "/sbin",
  "/lib",
  "/lib64",
  "/boot",
  "/proc",
  "/sys",
  "/dev",
  "/root",
  "/run",
];
const SEGMENTOS_PROHIBIDOS = new Set([
  "mente_v2",
  ".ssh",
  ".gnupg",
  ".aws",
  ".git",
  "rea",
]);

function tieneClavesPrototipoOpciones(valor: unknown, profundidad = 0): boolean {
  if (!valor || typeof valor !== "object") return false;
  if (profundidad > 8) return true;
  if (Array.isArray(valor)) {
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_OPCIONES.has(k)) return true;
    }
    return valor.some((x) => tieneClavesPrototipoOpciones(x, profundidad + 1));
  }
  const proto = Object.getPrototypeOf(valor);
  if (proto !== Object.prototype && proto !== null) return true;
  for (const k of Object.getOwnPropertyNames(valor)) {
    if (CLAVES_PROTOTIPO_OPCIONES.has(k)) return true;
    const v = (valor as Record<string, unknown>)[k];
    if (typeof v !== "function" && tieneClavesPrototipoOpciones(v, profundidad + 1)) return true;
  }
  return false;
}

export const AYUDA_ESME_ARRANCAR = `Uso: esme-arrancar [opciones]
  --puerto N             puerto en 127.0.0.1 (0..65535; por defecto 3840; 0 elige puerto libre).
  --datos ruta           carpeta de estado (permisos 0700; defecto ~/.local/share/esme-portal; jamás mente_v2).
  --solo-diagnostico     ejecuta solo el diagnóstico de primer minuto (CLIs, bwrap, llavero) y sale sin abrir puerto.
  --mostrar-url-token    imprime la URL con fragmento #ficha= en consola junto a una advertencia explícita de seguridad.
  --motores-reales       habilita por defecto los CLIs IA reales instalados (claude, gemini, qwen, opencode) con relevo automático.
  --falso                habilita modelos falsos locales para pruebas sin red ni credenciales.
  --ayuda                muestra esta ayuda.`;

export interface OpcionesArrancarCli {
  readonly puerto: number;
  readonly datos: string;
  readonly soloDiagnostico: boolean;
  readonly mostrarUrlToken: boolean;
  readonly motoresReales: boolean;
  readonly falso: boolean;
  readonly ayuda: boolean;
}

export interface ArchivoSesionArrancar {
  readonly version: 1;
  readonly pid: number;
  readonly iniciadoEn: string;
  readonly host: "127.0.0.1";
  readonly puerto: number;
  readonly urlPortal: string;
  readonly urlEstudio?: string | null;
  readonly urlCabina: string;
  readonly urlWs: string;
  readonly tokenBearer: string;
  readonly permisosEsperados: "0600";
  readonly organismoSelloSha256: string;
}

export interface OpcionesIniciarEsmeArrancar {
  readonly datos?: string;
  readonly puerto?: number;
  readonly soloDiagnostico?: boolean;
  readonly mostrarUrlToken?: boolean;
  readonly motoresReales?: boolean;
  readonly puenteCasas?: PuenteCasasReales;
  readonly falso?: boolean;
  readonly home?: string;
  readonly dirDistEstudio?: string;
  readonly navegarReal?: ConectorNavegadorRealV3;
  readonly menteViva?: ConectorMenteVivaV3;
  readonly probarBinario?: OpcionesArranque60s["probarBinario"];
  readonly timeoutSondaMs?: number;
  readonly plataforma?: NodeJS.Platform;
  readonly entornoDiagnostico?: OpcionesArranque60s["entornoDiagnostico"];
  readonly ejecutarTurnoModelo?: OpcionesAdaptadorPortal["ejecutarTurnoModelo"];
  readonly escribirSalida?: (linea: string) => void;
  readonly instalarSenales?: boolean;
  readonly ahora?: () => Date;
}

export interface InstanciaEsmeArrancada {
  readonly modo: "vivo" | "solo-diagnostico";
  readonly datos: string;
  readonly diagnostico: InformeArranque60s;
  readonly puerto: number | null;
  readonly urlPortal: string | null;
  readonly urlEstudio: string | null;
  readonly urlCabina: string | null;
  readonly urlWs: string | null;
  readonly rutaSesion: string | null;
  readonly tokenBearer: string | null;
  readonly organismo: OrganismoEsme | null;
  readonly resumenConsola: string;
  readonly cerrar: () => Promise<void>;
}

/** Alias explícito de diagnóstico de primer minuto (CLIs reales + higiene de llavero). */
export const diagnosticarArranque60s = ejecutarArranque60s;

/** Valida de forma estricta un número de puerto entero `0..65535`. */
export function parsearPuertoArranque(valor: unknown, defecto = 3840): number {
  if (valor === undefined) return defecto;
  if (typeof valor === "number") {
    if (!Number.isInteger(valor) || valor < 0 || valor > 65535) {
      throw new Error(`puerto inválido (${String(valor)}): debe ser un entero entre 0 y 65535`);
    }
    return valor;
  }
  if (typeof valor !== "string" || !/^\d{1,5}$/.test(valor.trim())) {
    throw new Error(`puerto inválido (${String(valor)}): debe ser un entero entre 0 y 65535`);
  }
  const n = Number.parseInt(valor.trim(), 10);
  if (!Number.isInteger(n) || n < 0 || n > 65535) {
    throw new Error(`puerto fuera de rango (${n}): debe estar entre 0 y 65535`);
  }
  return n;
}

/**
 * Valida fail-closed la carpeta `--datos` de `esme arrancar`.
 * Bloquea `/`, `$HOME`, `/tmp` raíz, prefijos de sistema (`/etc`, `/usr`, `/bin`, `/sbin`, `/var` salvo subcarpetas `/var/tmp/<subcarpeta>`),
 * `mente_v2`, `~/.ssh`, `~/.config/Esme` (insensible a mayúsculas), `~/rea`, symlinks y controles.
 */
export function validarRutaDatosArranque(rutaCruda: string, homeDir = homedir()): string {
  if (typeof rutaCruda !== "string" || !rutaCruda.trim() || CONTROLES_RUTA.test(rutaCruda)) {
    throw new Error("ruta --datos vacía o con caracteres de control prohibidos");
  }
  const resolvedHome = path.resolve(homeDir);
  const expandida =
    rutaCruda.trim() === "~"
      ? resolvedHome
      : rutaCruda.trim().startsWith("~/")
        ? path.join(resolvedHome, rutaCruda.trim().slice(2))
        : rutaCruda.trim();
  const absoluta = path.resolve(expandida);

  if (RAICES_PROHIBIDAS_DIRECTAS.has(absoluta) || absoluta === resolvedHome) {
    throw new Error(`ruta --datos prohibida (directorio raíz o sistema): ${absoluta}`);
  }
  for (const pref of PREFIJOS_SISTEMA_PROHIBIDOS) {
    if (absoluta === pref || absoluta.startsWith(`${pref}${path.sep}`)) {
      throw new Error(`ruta --datos prohibida (prefijo de sistema ${pref}): ${absoluta}`);
    }
  }
  if (absoluta === "/var" || (absoluta.startsWith("/var/") && !absoluta.startsWith("/var/tmp/"))) {
    throw new Error(`ruta --datos prohibida (solo se admite subcarpeta bajo /var/tmp/): ${absoluta}`);
  }

  const segmentos = absoluta.split(path.sep).filter(Boolean).map((s) => s.toLowerCase());
  for (const seg of segmentos) {
    if (SEGMENTOS_PROHIBIDOS.has(seg)) {
      throw new Error(`ruta --datos prohibida (contiene segmento sensible "${seg}"): ${absoluta}`);
    }
  }
  const dirConfigEsmeLower = path.join(resolvedHome, ".config", "esme").toLowerCase();
  const absolutaLower = absoluta.toLowerCase();
  if (absolutaLower === dirConfigEsmeLower || absolutaLower.startsWith(`${dirConfigEsmeLower}${path.sep}`)) {
    throw new Error(`ruta --datos prohibida (no puede usar ~/.config/Esme): ${absoluta}`);
  }

  const vr = validarRutaSeguraEspacio(absoluta, {
    home: resolvedHome,
    exigirSinSymlinks: true,
  });
  if (!vr.ok) {
    throw new Error(`ruta --datos rechazada: ${vr.motivo}`);
  }
  return vr.rutaReal;
}

/** Parsea argumentos de línea de comandos de `esme arrancar` de forma estricta. */
export function parsearArgumentosArrancar(
  argv: readonly string[],
  homeDir = homedir(),
): OpcionesArrancarCli {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      puerto: { type: "string" },
      datos: { type: "string" },
      "solo-diagnostico": { type: "boolean", default: false },
      "mostrar-url-token": { type: "boolean", default: false },
      "motores-reales": { type: "boolean", default: false },
      falso: { type: "boolean", default: false },
      ayuda: { type: "boolean", default: false },
    },
  });
  const puerto = parsearPuertoArranque(values.puerto, 3840);
  const datos = values.datos ?? path.join(homeDir, ".local", "share", "esme-portal");
  return {
    puerto,
    datos,
    soloDiagnostico: Boolean(values["solo-diagnostico"]),
    mostrarUrlToken: Boolean(values["mostrar-url-token"]),
    motoresReales: Boolean(values["motores-reales"]),
    falso: Boolean(values.falso),
    ayuda: Boolean(values.ayuda),
  };
}

function asegurarCarpetaDatos0700(rutaDatos: string): void {
  mkdirSync(rutaDatos, { recursive: true, mode: 0o700 });
  const stAntes = lstatSync(rutaDatos);
  if (stAntes.isSymbolicLink() || !stAntes.isDirectory()) {
    throw new Error(`ruta --datos no es un directorio regular seguro: ${rutaDatos}`);
  }
  chmodSync(rutaDatos, 0o700);
  const stDespues = lstatSync(rutaDatos);
  if ((stDespues.mode & 0o777) !== 0o700) {
    throw new Error(`no se pudieron fijar permisos 0700 en ${rutaDatos}`);
  }
}

function escribirSesionAtomica0600(rutaDatos: string, sesion: ArchivoSesionArrancar): string {
  const rutaFinal = path.join(rutaDatos, "sesion.json");
  try {
    const stExistente = lstatSync(rutaFinal);
    if (stExistente.isSymbolicLink() || !stExistente.isFile()) {
      throw new Error(`sesion.json existente es symlink o no es archivo regular: ${rutaFinal}`);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }

  const rutaTmp = path.join(rutaDatos, `.sesion-${process.pid}-${randomBytes(6).toString("hex")}.tmp`);
  const contenido = `${JSON.stringify(sesion, null, 2)}\n`;
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW;
  let fd: number | undefined;
  try {
    fd = openSync(rutaTmp, flags, 0o600);
    fchmodSync(fd, 0o600);
    writeSync(fd, contenido, 0, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(rutaTmp, rutaFinal);
    const stFinal = lstatSync(rutaFinal);
    if (stFinal.isSymbolicLink() || !stFinal.isFile() || (stFinal.mode & 0o777) !== 0o600) {
      throw new Error(`permisos inseguros en sesion.json (esperado 0600)`);
    }
    return rutaFinal;
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* ignorar */ }
    }
    try { unlinkSync(rutaTmp); } catch { /* ignorar */ }
    throw err;
  }
}

function borrarSesionSegura(
  rutaSesion: string,
  propietario: { readonly pid: number; readonly tokenBearer: string },
): void {
  try {
    const st = lstatSync(rutaSesion);
    if (st.isSymbolicLink() || !st.isFile()) return;
    const parsed = JSON.parse(readFileSync(rutaSesion, "utf8")) as Partial<ArchivoSesionArrancar>;
    if (parsed.pid !== propietario.pid || typeof parsed.tokenBearer !== "string") return;
    const hArchivo = createHash("sha256").update(parsed.tokenBearer, "utf8").digest();
    const hPropio = createHash("sha256").update(propietario.tokenBearer, "utf8").digest();
    if (!timingSafeEqual(hArchivo, hPropio)) return;
    unlinkSync(rutaSesion);
  } catch {
    /* ya eliminada o perteneciente a otra instancia */
  }
}

/** Construye el resumen de consola sin filtrar NUNCA el token Bearer ni secretos en rutas salvo con `mostrarUrlToken: true`. */
export function formatearResumenArranque(o: {
  readonly diagnostico: InformeArranque60s;
  readonly datos: string;
  readonly urlPortal?: string | null;
  readonly urlEstudio?: string | null;
  readonly urlCabina?: string | null;
  readonly rutaSesion?: string | null;
  readonly tokenBearer?: string | null;
  readonly mostrarUrlToken?: boolean;
}): string {
  const casas = o.diagnostico.casasDetectadas.length > 0 ? o.diagnostico.casasDetectadas.join(", ") : "ninguna detectada";
  const datosSeguro = redactarSecretosPortal(o.datos);
  const lineas: string[] = [
    `[esme-arrancar] Diagnóstico 60s: ${o.diagnostico.estadoGeneral} (${o.diagnostico.duracionMs} ms)`,
    `[esme-arrancar] Casas IA: ${casas} · bwrap: ${o.diagnostico.aislamientoBwrapListo ? "listo" : "ausente"} · llavero: ${o.diagnostico.higieneLlavero.nivel}`,
    `[esme-arrancar] Carpeta de datos (0700): ${datosSeguro}`,
  ];
  if (o.urlPortal && o.urlCabina && o.rutaSesion) {
    const sesionSegura = redactarSecretosPortal(o.rutaSesion);
    if (o.urlEstudio) {
      lineas.push(`[esme-arrancar] Esme Estudio v3:  ${o.urlEstudio}`);
    }
    lineas.push(`[esme-arrancar] Portal Universal: ${o.urlPortal}`);
    lineas.push(`[esme-arrancar] Cabina Técnica:   ${o.urlCabina}`);
    lineas.push(`[esme-arrancar] Sesión privada:   ${sesionSegura} (0600 — ficha Bearer oculta en consola)`);
    if (o.mostrarUrlToken && o.tokenBearer) {
      lineas.push(
        `[esme-arrancar] [ADVERTENCIA SEGURIDAD] --mostrar-url-token activo: NO compartas ni guardes esta línea en logs públicos.`,
      );
      lineas.push(`[esme-arrancar] URL directa:      ${o.urlEstudio ?? o.urlPortal}#ficha=${o.tokenBearer}`);
    }
  } else {
    lineas.push(`[esme-arrancar] Modo --solo-diagnostico completado (0 puertos abiertos).`);
  }
  return `${lineas.join("\n")}\n`;
}

function existeBuildEstudioSeguro(dirDist: string): boolean {
  try {
    const stDir = lstatSync(dirDist);
    if (stDir.isSymbolicLink() || !stDir.isDirectory()) return false;
    const stHtml = lstatSync(path.join(dirDist, "studio.html"));
    return !stHtml.isSymbolicLink() && stHtml.isFile();
  } catch {
    return false;
  }
}

/**
 * Arranca Esme en vivo en 1 comando:
 * 1) valida opciones (anti-prototype-pollution), `--datos` (`0700`, fail-closed) y `--puerto` (`0..65535`),
 * 2) corre `ejecutarArranque60s`,
 * 3) si no es `--solo-diagnostico`, instancia `crearOrganismoEsme` + `crearAdaptadoresPortal` y levanta `PortalUniversal` v2 + `Cabina` en `127.0.0.1`,
 * 4) guarda `<datos>/sesion.json` (`0600`) sin imprimir jamás la ficha por defecto, y registra apagado limpio.
 */
export async function iniciarEsmeArrancar(
  opciones: OpcionesIniciarEsmeArrancar = {},
): Promise<InstanciaEsmeArrancada> {
  if (!opciones || typeof opciones !== "object" || Array.isArray(opciones) || tieneClavesPrototipoOpciones(opciones)) {
    throw new Error("opciones de iniciarEsmeArrancar inválidas o con claves de prototipo");
  }
  const homeDir = opciones.home ?? homedir();
  const ahora = opciones.ahora ?? (() => new Date());
  const puerto = parsearPuertoArranque(opciones.puerto, 3840);
  const datosCrudo = opciones.datos ?? path.join(homeDir, ".local", "share", "esme-portal");
  const datosReal = validarRutaDatosArranque(datosCrudo, homeDir);
  asegurarCarpetaDatos0700(datosReal);

  const diagnostico = await diagnosticarArranque60s({
    carpetaDatos: datosReal,
    home: homeDir,
    ...(opciones.plataforma ? { plataforma: opciones.plataforma } : {}),
    ...(opciones.entornoDiagnostico ? { entornoDiagnostico: opciones.entornoDiagnostico } : {}),
    ...(opciones.probarBinario ? { probarBinario: opciones.probarBinario } : {}),
    ...(opciones.timeoutSondaMs !== undefined ? { timeoutSondaMs: opciones.timeoutSondaMs } : {}),
    ahora,
  });

  if (opciones.soloDiagnostico) {
    const resumenConsola = formatearResumenArranque({ diagnostico, datos: datosReal });
    opciones.escribirSalida?.(resumenConsola);
    return {
      modo: "solo-diagnostico",
      datos: datosReal,
      diagnostico,
      puerto: null,
      urlPortal: null,
      urlEstudio: null,
      urlCabina: null,
      urlWs: null,
      rutaSesion: null,
      tokenBearer: null,
      organismo: null,
      resumenConsola,
      cerrar: async () => {},
    };
  }

  const organismo = crearOrganismoEsme({
    raizDatos: datosReal,
    home: homeDir,
    ahora,
  });
  const saludInicial = organismo.estadoSaludGlobal();
  const revisorSano = !saludInicial.organos.revisorCiego.pausaSeguridad;
  const llaveroSano = diagnostico.higieneLlavero.llaveroRealDisponible;
  const verificadorVerde = diagnostico.estadoGeneral !== "requiere-requisitos";
  const leyInicial =
    !diagnostico.aislamientoBwrapListo || !revisorSano
      ? "direct-law"
      : !verificadorVerde || !llaveroSano
        ? "alternate-law"
        : "normal-law";
  const adaptadoresPortal = {
    ...crearAdaptadoresPortal(organismo, {
      ahora: () => ahora().getTime(),
      ...(opciones.ejecutarTurnoModelo ? { ejecutarTurnoModelo: opciones.ejecutarTurnoModelo } : {}),
    }),
    leyVueloInicial: {
      ley: leyInicial,
      motivo:
        leyInicial === "normal-law"
          ? "Pre-vuelo de arranque 60s aprobado: aislamiento bwrap, llavero seguro y Revisor Ciego activos."
          : leyInicial === "alternate-law"
            ? !llaveroSano
              ? "Degradación a LEY ALTERNA: llavero seguro del sistema ausente (basic_text); acciones irreversibles retenidas."
              : "Requisitos pendientes en diagnóstico de arranque; autonomía acotada en LEY ALTERNA."
            : "Degradación segura a LEY DIRECTA: falta aislamiento bwrap o pausa del Revisor Ciego.",
      sensores: {
        sandboxActivo: diagnostico.aislamientoBwrapListo,
        llaveroSano,
        revisorCiegoSano: revisorSano,
        verificadorVerde,
      },
      prevueloAprobado: leyInicial === "normal-law",
    },
  } as const;

  const servidor = await ServidorEsme.crear({
    datos: datosReal,
    fabrica: fabricaPorDefecto({ falso: Boolean(opciones.falso) }),
    ...(opciones.falso ? { modeloPorDefecto: "falso" } : {}),
  });

  const fichaSesion = randomBytes(32).toString("base64url");
  const dirDistEstudio = path.resolve(opciones.dirDistEstudio ?? rutaDistEstudioPorDefecto());
  const estudioDisponible = existeBuildEstudioSeguro(dirDistEstudio);
  const manejadorEstudio = estudioDisponible
    ? crearManejadorEstudioV3({ dirDist: dirDistEstudio, prefijo: "/estudio", servirRaiz: true, permitirAssetsRaiz: true })
    : null;
  const puenteCasas =
    opciones.puenteCasas ??
    crearPuenteCasasReales({
      home: homeDir,
      libroEmpirico: organismo.libroEmpirico,
      ahora,
    });
  const apiEstudio = crearApiEstudioVivo({
    organismo,
    tokenBearer: fichaSesion,
    dirDatos: datosReal,
    puenteCasas,
    usarMotoresRealesDefecto: Boolean(opciones.motoresReales),
    ...(opciones.navegarReal ? { navegarReal: opciones.navegarReal } : {}),
    ...(opciones.menteViva ? { menteViva: opciones.menteViva } : {}),
    ahora,
  });

  let ws: WsEscuchando | undefined;
  let rutaSesion: string | undefined;
  try {
    ws = await escucharWs(servidor, {
      host: "127.0.0.1",
      puerto,
      escribirFicha: false,
      ficha: fichaSesion,
      manejadorHttpPrevio: async (req, res) => {
        if (await apiEstudio.manejarPeticion(req, res)) return true;
        const rawUrl = req.url ?? "/";
        const pathname = rawUrl.includes("?") ? rawUrl.slice(0, rawUrl.indexOf("?")) : rawUrl;
        if (pathname === "/portal-clasico" || pathname === "/portal-clasico/") {
          if (!esHostBucleEstudio(req.headers.host) || !esOrigenBucleEstudio(req.headers.origin)) {
            res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
            res.end("portal clásico rechazado: origen o host fuera de bucle local\n");
            return true;
          }
          if ((req.method ?? "GET").toUpperCase() !== "GET") {
            res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET", "Cache-Control": "no-store" });
            res.end("solo GET permitido en /portal-clasico\n");
            return true;
          }
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": CSP_PORTAL_UNIVERSAL,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Cross-Origin-Resource-Policy": "same-origin",
          });
          res.end(renderizarHtmlPortalUniversal());
          return true;
        }
        if (manejadorEstudio && (await manejadorEstudio(req, res))) return true;
        return false;
      },
      organismo: {
        datos: datosReal,
        opcionesPortal: adaptadoresPortal,
      },
    });
    const salud = organismo.estadoSaludGlobal();
    const urlPortal = `http://127.0.0.1:${ws.puerto}/portal`;
    const urlEstudio = estudioDisponible ? `http://127.0.0.1:${ws.puerto}/estudio` : null;
    const urlCabina = `http://127.0.0.1:${ws.puerto}/cabina`;
    rutaSesion = escribirSesionAtomica0600(datosReal, {
      version: 1,
      pid: process.pid,
      iniciadoEn: ahora().toISOString(),
      host: "127.0.0.1",
      puerto: ws.puerto,
      urlPortal,
      ...(urlEstudio ? { urlEstudio } : {}),
      urlCabina,
      urlWs: ws.url,
      tokenBearer: ws.ficha,
      permisosEsperados: "0600",
      organismoSelloSha256: salud.selloSha256,
    });

    const resumenConsola = formatearResumenArranque({
      diagnostico,
      datos: datosReal,
      urlPortal,
      urlEstudio,
      urlCabina,
      rutaSesion,
      tokenBearer: ws.ficha,
      mostrarUrlToken: Boolean(opciones.mostrarUrlToken),
    });
    opciones.escribirSalida?.(resumenConsola);

    let cerrandoPromesa: Promise<void> | null = null;
    const onSigint = () => { void cerrar(); };
    const onSigterm = () => { void cerrar(); };

    const cerrar = (): Promise<void> => {
      if (cerrandoPromesa) return cerrandoPromesa;
      cerrandoPromesa = (async () => {
        if (opciones.instalarSenales) {
          process.off("SIGINT", onSigint);
          process.off("SIGTERM", onSigterm);
        }
        try {
          await apiEstudio.cerrar();
        } finally {
          try {
            if (ws) await ws.cerrar();
          } finally {
            try {
              await servidor.cerrar();
            } finally {
              if (rutaSesion && ws) borrarSesionSegura(rutaSesion, { pid: process.pid, tokenBearer: ws.ficha });
            }
          }
        }
      })();
      return cerrandoPromesa;
    };

    if (opciones.instalarSenales) {
      process.on("SIGINT", onSigint);
      process.on("SIGTERM", onSigterm);
    }

    return {
      modo: "vivo",
      datos: datosReal,
      diagnostico,
      puerto: ws.puerto,
      urlPortal,
      urlEstudio,
      urlCabina,
      urlWs: ws.url,
      rutaSesion,
      tokenBearer: ws.ficha,
      organismo,
      resumenConsola,
      cerrar,
    };
  } catch (err) {
    await apiEstudio.cerrar().catch(() => {});
    if (rutaSesion && ws) borrarSesionSegura(rutaSesion, { pid: process.pid, tokenBearer: ws.ficha });
    try { if (ws) await ws.cerrar(); } catch { /* ignorar */ }
    try { await servidor.cerrar(); } catch { /* ignorar */ }
    throw err;
  }
}

/** Punto de entrada CLI de `esme arrancar`. */
export async function ejecutarCliArrancar(
  argv: readonly string[] = process.argv.slice(2),
  io: {
    readonly stdout?: (txt: string) => void;
    readonly stderr?: (txt: string) => void;
    readonly home?: string;
    readonly esperarSenal?: boolean;
  } = {},
): Promise<number> {
  const out = io.stdout ?? ((t) => { process.stdout.write(t); });
  const errOut = io.stderr ?? ((t) => { process.stderr.write(t); });

  let cfg: OpcionesArrancarCli;
  try {
    cfg = parsearArgumentosArrancar(argv, io.home);
  } catch (err) {
    errOut(`[esme-arrancar] argumento inválido: ${redactarSecretosPortal((err as Error).message)}\n`);
    return 2;
  }

  if (cfg.ayuda) {
    out(`${AYUDA_ESME_ARRANCAR}\n`);
    return 0;
  }

  try {
    const inst = await iniciarEsmeArrancar({
      datos: cfg.datos,
      puerto: cfg.puerto,
      soloDiagnostico: cfg.soloDiagnostico,
      mostrarUrlToken: cfg.mostrarUrlToken,
      motoresReales: cfg.motoresReales,
      falso: cfg.falso,
      ...(io.home ? { home: io.home } : {}),
      escribirSalida: out,
      instalarSenales: false,
    });
    if (cfg.soloDiagnostico || io.esperarSenal === false) {
      await inst.cerrar();
      return 0;
    }
    await new Promise<void>((resolve) => {
      const finalizar = () => {
        process.off("SIGINT", finalizar);
        process.off("SIGTERM", finalizar);
        void inst.cerrar().finally(resolve);
      };
      process.on("SIGINT", finalizar);
      process.on("SIGTERM", finalizar);
    });
    return 0;
  } catch (err) {
    errOut(`[esme-arrancar] error: ${redactarSecretosPortal((err as Error).message)}\n`);
    return 1;
  }
}

const esEjecucionDirecta =
  typeof process.argv[1] === "string" &&
  (import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href ||
    process.argv[1].endsWith(`${path.sep}esme-arrancar.mjs`) ||
    process.argv[1].endsWith(`${path.sep}esme-arrancar`));

if (esEjecucionDirecta) {
  void ejecutarCliArrancar().then((codigo) => {
    process.exitCode = codigo;
  });
}

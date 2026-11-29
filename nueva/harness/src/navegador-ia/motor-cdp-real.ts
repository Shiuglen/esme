// Motor CDP Nativo Real del Navegador Agéntico 4-Peldaños de Esme (Ronda 12 — 0 dependencias npm externas):
// - Usa `globalThis.WebSocket` y `globalThis.fetch` nativos de Node 26.12.0 + `spawn`/`execFile` con `shell: false`.
// - Auto-descubrimiento loopback estricto (`127.0.0.1` / `[::1]` únicamente) de endpoints CDP (`/json/version`,
//   `/json/list`) para Chrome 158 (`--autoConnect` / remote-debugging), Brave o Lightpanda externo (0 código AGPL).
// - Lanzador aislado de Chrome 158 Headless (`/usr/bin/google-chrome`, `--headless=new`, `--remote-debugging-address=127.0.0.1`,
//   `--remote-debugging-port=0`, `--user-data-dir` efímero `0700` en `/tmp/esme-cdp-*` borrado al cerrar, sandbox nativo activo,
//   `--no-first-run`, `--disable-extensions`; JAMÁS toca el perfil real del usuario sin endpoint explícito aprobado).
// - Cliente JSON-RPC CDP endurecido con lista negra dura de métodos prohibidos (0 cookies, 0 `DOMStorage`, 0 `IndexedDB`),
//   timeouts estrictos, tope de bytes y cierre determinista.
// - Ejecuta EN VIVO los 4 Peldaños sobre el navegador real:
//   · Peldaño 0 (`WebMCP` W3C `document.modelContext` / `navigator.modelContext`) gobernado por `MotorWebMcpNativo`.
//   · Peldaño 1 (`Accessibility.getFullAXTree` + `getComputedStyle`/`getBoundingClientRect` reales) -> `arbol-refs.ts` (`@e1..@eN`).
//   · Acciones gobernadas (`clickRef`, `escribirRef`) vía `DOM.resolveNode` + `Input.dispatchMouseEvent` / `DOM.focus` + `Input.insertText`
//     pasando por `RevisorCiego`, `CapacidadObjeto` y `traspasarAHumano` automático ante login/passkey/2FA/pago/CAPTCHA.
//   · Captura `Page.captureScreenshot` en memoria con tope de bytes y sello SHA-256.

import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { access, chmod, lstat, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import {
  contieneClavesPrototipoOSimbolos,
  generarParLlavesCapacidad,
  MotorCapacidadesObjeto,
  type CapacidadObjeto,
} from "../capacidades-wit/motor-capacidades.js";
import {
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
} from "../ecosistema/validador-pi-schema.js";
import {
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";
import {
  type ConfirmacionHumanaAccion,
  type DatosHostilesEnvueltos,
  envolverDatosHostiles,
} from "../investigacion/puente-navegador-pc.js";
import {
  type CategoriaMandato,
  type GestorMandatosEd25519,
  type MandatoFirmadoEd25519,
  type PoliticaRevisorCiego,
  type RevisorCiego,
} from "../organismo/revisor-ciego-y-mandatos.js";
import {
  type BandejaTeNecesita,
  type TarjetaBandeja,
} from "../rutinas/bandeja-decisiones.js";
import {
  destilarArbolAxARefs,
  ejecutarAccionSobreRef,
  estimarTokensTexto,
  verificarSelloSnapshotRefs,
  type NodoDomAxCrudo,
  type ResultadoAccionRef,
  type SnapshotArbolRefs,
} from "./arbol-refs.js";
import {
  detectarNecesidadTraspasoHumano,
  validarEndpointCdpLoopback,
  type MotivoTraspasoHumano,
} from "./gestor-motores-pestanas.js";
import {
  MotorWebMcpNativo,
  type DeclaracionHerramientaWebMcpCruda,
  type HerramientaWebMcpValidada,
  type ResultadoInvocacionWebMcp,
} from "./webmcp-nativo.js";

export const BINARIOS_CHROME_PERMITIDOS = new Set([
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/brave-browser",
  "/opt/google/chrome/google-chrome",
]);

const PREFIJOS_REALPATH_CHROME_PERMITIDOS = [
  "/opt/google/chrome/",
  "/usr/bin/",
  "/usr/lib/",
  "/opt/brave.com/",
  "/snap/chromium/",
];

export const PUERTOS_DESCUBRIMIENTO_CDP_DEFECTO: readonly number[] = [9222, 9223, 9224, 9333];
export const TIMEOUT_COMANDO_CDP_DEFECTO_MS = 10_000;
export const TIMEOUT_COMANDO_CDP_TECHO_MS = 30_000;
export const TIMEOUT_LANZAR_CHROME_MS = 15_000;
export const MAX_BYTES_MENSAJE_CDP = 16 * 1024 * 1024; // 16 MiB
export const MAX_BYTES_CAPTURA_DEFECTO = 2 * 1024 * 1024; // 2 MiB
export const MAX_BYTES_CAPTURA_TECHO = 4 * 1024 * 1024; // 4 MiB
export const MAX_NODOS_AX_INSPECCIONAR = 300;
export const DOMINIO_PRUEBA_LOOPBACK_INTERNO = "loopback-prueba.esme.test";

/**
 * Patrones de bloqueo de Modo Turbo (trackers, anuncios, webfonts y media pesada).
 * SIEMPRE se concatenan sobre las reglas anti-SSRF (jamás las reemplazan ni debilitan).
 */
export const MODO_TURBO_BLOQUEOS: readonly string[] = Object.freeze([
  "*://*.google-analytics.com/*",
  "*://*.googletagmanager.com/*",
  "*://*.doubleclick.net/*",
  "*://*.googlesyndication.com/*",
  "*://*.adservice.google.com/*",
  "*://*.facebook.net/*",
  "*://connect.facebook.net/*",
  "*://*.hotjar.com/*",
  "*://*.mixpanel.com/*",
  "*://*.segment.io/*",
  "*://*.amplitude.com/*",
  "*://*.clarity.ms/*",
  "*://*.sentry.io/*",
  "*://*.ads-twitter.com/*",
  "*://fonts.googleapis.com/*",
  "*://fonts.gstatic.com/*",
  "*.woff",
  "*.woff2",
  "*.ttf",
  "*.otf",
  "*.eot",
  "*.mp4",
  "*.webm",
  "*.avi",
  "*.mov",
  "*.mkv",
  "*.mp3",
  "*.wav",
  "*.flac",
  "*.ogg",
]);

/** Construye la lista completa de URLs bloqueadas por `Network.setBlockedURLs` (anti-SSRF inviolable + Modo Turbo opcional). */
export function construirPatronesBloqueoRedCdp(
  permitirLoopbackPruebas = false,
  modoTurbo = false,
): readonly string[] {
  const rangos172 = Array.from({ length: 16 }, (_, k) => `*://172.${16 + k}.*/*`);
  const rangosCgnat = Array.from({ length: 64 }, (_, k) => `*://100.${64 + k}.*/*`);
  return [
    "*://169.254.*/*",
    "*://169.254.*:*/*",
    "*://metadata.google.internal/*",
    "*://metadata.google.internal:*/*",
    "*://0.0.0.0/*",
    "*://0.0.0.0:*/*",
    "*://10.*/*",
    "*://192.168.*/*",
    ...rangos172,
    ...rangosCgnat,
    "*://[::ffff:*]/*",
    "*://[fc*/*",
    "*://[fd*/*",
    "*://[fe80:*/*",
    "file://*",
    ...(permitirLoopbackPruebas
      ? []
      : [
          "*://127.*/*",
          "*://127.*:*/*",
          "*://localhost/*",
          "*://localhost:*/*",
          "*://[::1]/*",
          "*://[::1]:*/*",
        ]),
    ...(modoTurbo ? MODO_TURBO_BLOQUEOS : []),
  ];
}

const RE_CONTROL_Y_ZERO_WIDTH = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/;
const RE_ESQUEMA_NAVEGACION_PROHIBIDO = /^(?:file|javascript|vbscript|data|chrome|chrome-extension|about|blob|ftp|ws|wss):/i;

// Lista negra estricta de métodos CDP prohibidos (0 cookies, 0 storage, 0 credenciales)
const PREFIJOS_CDP_PROHIBIDOS = [
  "DOMStorage.",
  "IndexedDB.",
  "CacheStorage.",
  "WebAuthn.",
  "Autofill.",
  "Fetch.",
  "Debugger.",
  "HeapProfiler.",
];
const METODOS_CDP_PROHIBIDOS = new Set([
  "Network.getCookies",
  "Network.getAllCookies",
  "Network.setCookie",
  "Network.setCookies",
  "Network.deleteCookies",
  "Network.getResponseBody",
  "Network.getRequestPostData",
  "Storage.getCookies",
  "Storage.setCookies",
  "Storage.clearCookies",
  "Storage.getSharedStorageEntries",
  "Target.exposeDevToolsProtocol",
  "Browser.getBrowserCommandLine",
  "Page.setDownloadBehavior",
  "Browser.setDownloadBehavior",
]);

const DOMINIOS_REBINDING = [
  "nip.io",
  "sslip.io",
  "xip.io",
  "localtest.me",
  "lvh.me",
  "vcap.me",
  "traefik.me",
  "rbndr.us",
  "rebind.network",
  "1u.ms",
];

export type TipoMotorCdpDescubierto = "chrome" | "brave" | "lightpanda" | "chromium" | "cdp-generico";

export interface EndpointCdpDescubierto {
  readonly endpointHttp: string;
  readonly webSocketDebuggerUrl: string;
  readonly navegador: string;
  readonly tipoMotor: TipoMotorCdpDescubierto;
  readonly protocoloVersion: string;
  readonly totalPestanas: number;
}

export interface ResultadoValidacionUrlCdp {
  readonly permitida: boolean;
  readonly urlNormalizada?: string;
  readonly hostname?: string;
  readonly esLoopbackPrueba?: boolean;
  readonly motivo?: string;
}

export interface OpcionesSesionCdpReal {
  /** Endpoint CDP loopback explícito (`http://127.0.0.1:9222`) si el usuario aprobó conectar a su navegador real. */
  readonly endpointCdpExistente?: string;
  /** Obligatorio `true` si se conecta a `endpointCdpExistente` (navegador real del usuario). */
  readonly aprobacionUsuarioNavegadorReal?: boolean;
  /**
   * Directorio persistente propio de Esme (`0700`, validado fail-closed vía `validarYPrepararPerfilPropioNavegador`).
   * A diferencia del perfil efímero `/tmp/esme-cdp-*`, JAMÁS se borra en `cerrar()`.
   */
  readonly perfilPersistenteDir?: string;
  /** Binario Chrome/Chromium permitido de la lista blanca (defecto `/usr/bin/google-chrome`). */
  readonly binarioChrome?: string;
  /** Permite navegar a `http://127.0.0.1:<puerto>` SOLO en pruebas locales explícitas (defecto `false`). */
  readonly permitirLoopbackPruebas?: boolean;
  readonly motorCapacidades?: MotorCapacidadesObjeto;
  readonly capacidadPestana?: CapacidadObjeto;
  readonly revisorCiego?: RevisorCiego;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly bandeja?: BandejaTeNecesita;
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly verificarDirectLaw?: () => boolean;
  readonly timeoutComandoMs?: number;
  /** Activa el bloqueo Modo Turbo (trackers, anuncios, webfonts y media pesada) sin debilitar anti-SSRF. */
  readonly modoTurbo?: boolean;
  readonly ahora?: () => Date;
}

export interface ResultadoDesplazamientoCdp {
  readonly ok: boolean;
  readonly deltaY: number;
  readonly scrollYAnterior: number;
  readonly scrollYActual: number;
  readonly altoDocumento: number;
  readonly altoViewport: number;
  readonly alFinal: boolean;
  readonly motivo: string;
}

export interface CajaDomRefCdp {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface EventoConsolaTelemetriaCdp {
  readonly nivel: "error" | "warning" | "log";
  readonly texto: string;
  readonly en: string;
}

export interface EventoFalloHttpTelemetriaCdp {
  readonly urlSinQuery: string;
  readonly estadoHttp: number;
  readonly tipoRecurso?: string;
  readonly en: string;
}

export interface TelemetriaPaginaCdp {
  readonly ok: true;
  readonly url: string;
  readonly erroresConsola: readonly EventoConsolaTelemetriaCdp[];
  readonly excepcionesPagina: readonly string[];
  readonly fallosHttp: readonly EventoFalloHttpTelemetriaCdp[];
  readonly solicitudesEnVuelo: number;
  readonly totalPeticionesRed: number;
}

export interface CompresionHtmlReal {
  readonly bytesHtmlCrudo: number;
  readonly tokensHtmlCrudo: number;
  readonly tokensSnapshot: number;
  readonly ratioCompresionHtml: number;
}

export interface ResultadoExtraccionRefsCdp {
  readonly ok: boolean;
  readonly peldanoUsado: 0 | 1;
  readonly url: string;
  readonly titulo: string;
  readonly snapshot?: SnapshotArbolRefs;
  readonly compresionHtmlReal?: CompresionHtmlReal;
  readonly webmcpTools: readonly HerramientaWebMcpValidada[];
  readonly traspasoDetectado?: {
    readonly requerido: boolean;
    readonly motivo?: MotivoTraspasoHumano;
    readonly tarjetaBandeja?: TarjetaBandeja;
  };
  readonly motivo?: string;
}

export interface ResultadoNavegacionCdp {
  readonly ok: boolean;
  readonly urlFinal: string;
  readonly titulo: string;
  readonly peldanoUsado: 0 | 1 | 2;
  readonly webmcpTools: readonly HerramientaWebMcpValidada[];
  readonly snapshot?: SnapshotArbolRefs;
  readonly compresionHtmlReal?: CompresionHtmlReal;
  readonly pausadaPorTraspaso: boolean;
  readonly traspasoHumano?: {
    readonly requerido: boolean;
    readonly motivo?: MotivoTraspasoHumano;
    readonly tarjetaBandeja?: TarjetaBandeja;
    readonly instruccionHumana?: string;
  };
  readonly motivo: string;
}

export interface ResultadoCapturaPantallaCdp {
  readonly ok: boolean;
  readonly mimeType?: "image/png";
  readonly base64?: string;
  readonly bytes?: number;
  readonly sha256?: string;
  readonly capturadaEn: string;
  readonly motivo: string;
}

export interface ResultadoAccionCdp {
  readonly ok: boolean;
  readonly ejecutada: boolean;
  readonly estado: ResultadoAccionRef["estado"] | "pausada-traspaso-humano" | "bloqueada-direct-law" | "bloqueada-capacidad" | "sin-snapshot";
  readonly ref: string;
  readonly requiereMandatoOConfirmacion: boolean;
  readonly resultadoRef?: ResultadoAccionRef;
  readonly traspasoHumano?: {
    readonly motivo: MotivoTraspasoHumano;
    readonly tarjetaBandeja?: TarjetaBandeja;
  };
  readonly motivo: string;
}

interface AxNodeCdp {
  readonly nodeId: string;
  readonly ignored?: boolean;
  readonly role?: { readonly type?: string; readonly value?: string };
  readonly name?: { readonly type?: string; readonly value?: string };
  readonly value?: { readonly type?: string; readonly value?: string };
  readonly properties?: readonly { readonly name: string; readonly value?: { readonly value?: unknown } }[];
  readonly backendDOMNodeId?: number;
  readonly childIds?: readonly string[];
}

interface InspeccionDomNodoCdp {
  readonly oculto: boolean;
  readonly etiqueta: string;
  readonly rolAttr?: string;
  readonly tipoInput?: string;
  readonly name?: string;
  readonly id?: string;
  readonly href?: string;
  readonly autocomplete?: string;
  readonly ariaLabel?: string;
  readonly placeholder?: string;
  readonly title?: string;
  readonly valor?: string;
  readonly textoDirecto?: string;
  readonly protegido: boolean;
  readonly deshabilitado: boolean;
  readonly rect: { readonly ancho: number; readonly alto: number; readonly x: number; readonly y: number };
  readonly opacity: number;
  readonly opcionesSelect?: readonly string[];
}

function sha256Hex(txt: string | Buffer): string {
  return createHash("sha256").update(txt).digest("hex");
}

function clasificarMotorDesdeUserAgent(browserStr: string): TipoMotorCdpDescubierto {
  const low = browserStr.toLowerCase();
  if (low.includes("lightpanda")) return "lightpanda";
  if (low.includes("brave")) return "brave";
  if (low.includes("chrome")) return "chrome";
  if (low.includes("chromium")) return "chromium";
  return "cdp-generico";
}

function esMetodoCdpProhibido(metodo: string): boolean {
  if (METODOS_CDP_PROHIBIDOS.has(metodo)) return true;
  return PREFIJOS_CDP_PROHIBIDOS.some((p) => metodo.startsWith(p));
}

/** Valida que un binario de navegador pertenezca a la lista blanca y resuelva en una ruta del sistema no escribible por otros. */
export async function validarBinarioChromePermitido(binarioCrudo: string): Promise<{
  readonly valido: boolean;
  readonly rutaReal?: string;
  readonly motivo?: string;
}> {
  if (typeof binarioCrudo !== "string" || !BINARIOS_CHROME_PERMITIDOS.has(binarioCrudo.trim())) {
    return { valido: false, motivo: `binario de navegador fuera de lista blanca: «${String(binarioCrudo)}»` };
  }
  const ruta = binarioCrudo.trim();
  try {
    await access(ruta, fsConstants.X_OK);
    const real = await realpath(ruta);
    if (!PREFIJOS_REALPATH_CHROME_PERMITIDOS.some((p) => real.startsWith(p))) {
      return { valido: false, motivo: `realpath de navegador fuera de rutas de sistema confiables: ${real}` };
    }
    const st = await stat(real);
    if (!st.isFile() || (st.mode & 0o111) === 0 || (st.mode & 0o002) !== 0) {
      return { valido: false, motivo: `permisos inseguros en binario de navegador: ${real}` };
    }
    return { valido: true, rutaReal: real };
  } catch (err) {
    return { valido: false, motivo: `binario de navegador no accesible: ${(err as Error).message}` };
  }
}

/** Detecta qué binarios de navegador seguros están instalados localmente (sin lanzar procesos). */
export async function detectarBinariosNavegadorLocales(): Promise<readonly { readonly binario: string; readonly rutaReal: string }[]> {
  const encontrados: { readonly binario: string; readonly rutaReal: string }[] = [];
  for (const bin of BINARIOS_CHROME_PERMITIDOS) {
    const v = await validarBinarioChromePermitido(bin);
    if (v.valido && v.rutaReal) {
      encontrados.push({ binario: bin, rutaReal: v.rutaReal });
    }
  }
  return encontrados;
}

/**
 * Valida estrictamente una URL antes de navegar en CDP:
 * - Bloquea `file:`, `javascript:`, `data:`, `chrome:`, `about:`, credenciales, IPs privadas/link-local/metadata (`169.254.169.254`),
 *   DNS rebinding y puertos prohibidos.
 * - Permite `http://127.0.0.1:<puerto>` o `http://[::1]:<puerto>` (puerto `1024..65535`) EXCLUSIVAMENTE cuando
 *   `permitirLoopbackPruebas === true` (desactivado por defecto).
 */
export async function validarUrlNavegacionCdp(
  urlCruda: string,
  opciones: {
    readonly permitirLoopbackPruebas?: boolean;
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema?: boolean;
  } = {},
): Promise<ResultadoValidacionUrlCdp> {
  if (typeof urlCruda !== "string" || !urlCruda.trim() || urlCruda.length > 2048) {
    return { permitida: false, motivo: "URL vacía, no cadena o demasiado larga" };
  }
  const limpia = urlCruda.trim();
  if (RE_CONTROL_Y_ZERO_WIDTH.test(limpia) || /\s/.test(limpia)) {
    return { permitida: false, motivo: "URL contiene caracteres de control, zero-width o espacios" };
  }
  if (RE_ESQUEMA_NAVEGACION_PROHIBIDO.test(limpia)) {
    return { permitida: false, motivo: `esquema de URL prohibido en navegador CDP: ${limpia.slice(0, 32)}` };
  }
  let u: URL;
  try {
    u = new URL(limpia);
  } catch {
    return { permitida: false, motivo: "URL malformada" };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return { permitida: false, motivo: `solo se admiten http:/https: (recibido: ${u.protocol})` };
  }
  if (u.username || u.password) {
    return { permitida: false, motivo: "URL con credenciales embebidas prohibida" };
  }

  const hostLower = u.hostname.toLowerCase();
  if (DOMINIOS_REBINDING.some((d) => hostLower === d || hostLower.endsWith(`.${d}`))) {
    return { permitida: false, motivo: `dominio de DNS rebinding prohibido: ${hostLower}` };
  }

  // Modo loopback estricto SOLO cuando `permitirLoopbackPruebas === true` (tests locales controlados)
  if (opciones.permitirLoopbackPruebas === true && (hostLower === "127.0.0.1" || hostLower === "[::1]" || hostLower === "::1")) {
    // Exigir sintaxis literal de host loopback (sin octales/decimales como 0177.0.0.1)
    if (!/^https?:\/\/(?:127\.0\.0\.1|\[::1\]):(\d{4,5})(?:\/|$)/i.test(limpia)) {
      return { permitida: false, motivo: "URL loopback de prueba debe usar 127.0.0.1 o [::1] literal con puerto 1024..65535" };
    }
    const puerto = Number.parseInt(u.port, 10);
    if (!Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
      return { permitida: false, motivo: `puerto loopback de prueba fuera de 1024..65535: ${u.port}` };
    }
    return {
      permitida: true,
      urlNormalizada: u.toString(),
      hostname: hostLower === "::1" ? "[::1]" : hostLower,
      esLoopbackPrueba: true,
    };
  }

  // En producción: validación anti-SSRF pública estricta (bloquea 127.0.0.1, ::1, 169.254.169.254, 10.0.0.0/8, localhost, etc.)
  const ssrf = await validarUrlPublicaAntiSsrf(limpia, {
    resolverDns: opciones.resolverDns,
    usarDnsSistema: opciones.usarDnsSistema ?? false,
  });
  if (!ssrf.permitida || !ssrf.urlNormalizada || !ssrf.hostname) {
    return { permitida: false, motivo: ssrf.motivo ?? "URL bloqueada por anti-SSRF" };
  }
  return {
    permitida: true,
    urlNormalizada: ssrf.urlNormalizada,
    hostname: ssrf.hostname.toLowerCase(),
    esLoopbackPrueba: false,
  };
}

/**
 * Auto-descubre endpoints CDP activos EXCLUSIVAMENTE en loopback (`127.0.0.1` / `[::1]`):
 * consulta `/json/version` y `/json/list` con timeout corto y `redirect: "error"`.
 */
export async function descubrirEndpointsCdpLoopback(opciones: {
  readonly puertos?: readonly number[];
  readonly host?: "127.0.0.1" | "[::1]";
  readonly timeoutMs?: number;
} = {}): Promise<readonly EndpointCdpDescubierto[]> {
  const host = opciones.host === "[::1]" ? "[::1]" : "127.0.0.1";
  const puertos = (opciones.puertos ?? PUERTOS_DESCUBRIMIENTO_CDP_DEFECTO).filter(
    (p) => Number.isInteger(p) && p >= 1024 && p <= 65535,
  );
  const timeoutMs = Math.max(150, Math.min(3000, opciones.timeoutMs ?? 600));
  const descubiertos: EndpointCdpDescubierto[] = [];

  await Promise.all(
    puertos.map(async (puerto) => {
      const base = `http://${host}:${puerto}`;
      const valBase = validarEndpointCdpLoopback(base);
      if (!valBase.valido) return;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const resVer = await fetch(`${base}/json/version`, {
          method: "GET",
          redirect: "error",
          signal: ac.signal,
        });
        if (!resVer.ok) return;
        const txtVer = await resVer.text();
        if (txtVer.length > 64 * 1024) return;
        const ver = JSON.parse(txtVer) as Record<string, unknown>;
        if (!ver || typeof ver !== "object" || contieneClavesPrototipoOSimbolos(ver)) return;
        const wsRaw = typeof ver.webSocketDebuggerUrl === "string" ? ver.webSocketDebuggerUrl : "";
        const valWs = validarEndpointCdpLoopback(wsRaw);
        if (!valWs.valido || !valWs.normalizado) return;
        // Verificar mismo host y puerto que el endpoint sondeado
        const uWs = new URL(valWs.normalizado);
        if (Number.parseInt(uWs.port, 10) !== puerto) return;

        let totalPestanas = 0;
        try {
          const resList = await fetch(`${base}/json/list`, {
            method: "GET",
            redirect: "error",
            signal: ac.signal,
          });
          if (resList.ok) {
            const txtList = await resList.text();
            if (txtList.length <= 256 * 1024) {
              const lista = JSON.parse(txtList) as unknown;
              if (Array.isArray(lista)) totalPestanas = lista.length;
            }
          }
        } catch {
          // `/json/list` opcional en algunos endpoints CDP mínimos
        }

        const navegador = redactarSecretosEcosistema(String(ver.Browser ?? "CDP")).slice(0, 120);
        descubiertos.push({
          endpointHttp: base,
          webSocketDebuggerUrl: valWs.normalizado,
          navegador,
          tipoMotor: clasificarMotorDesdeUserAgent(navegador),
          protocoloVersion: String(ver["Protocol-Version"] ?? "1.3").slice(0, 16),
          totalPestanas,
        });
      } catch {
        // Puerto cerrado o sin CDP activo
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  return descubiertos.sort((a, b) => (a.endpointHttp < b.endpointHttp ? -1 : a.endpointHttp > b.endpointHttp ? 1 : 0));
}

// =====================================================================================================================
// 1. Cliente JSON-RPC CDP Nativo sobre `globalThis.WebSocket` (0 dependencias externas)
// =====================================================================================================================

interface PendienteCdp {
  readonly resolve: (valor: Record<string, unknown>) => void;
  readonly reject: (err: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class ClienteCdpWebSocket {
  readonly wsUrl: string;
  private readonly ws: WebSocket;
  private readonly timeoutDefectoMs: number;
  private nextId = 1;
  private cerrado = false;
  private readonly pendientes = new Map<number, PendienteCdp>();
  private readonly oyentes = new Map<string, Set<(params: Record<string, unknown>, sessionId?: string) => void>>();

  private constructor(wsUrl: string, ws: WebSocket, timeoutDefectoMs: number) {
    this.wsUrl = wsUrl;
    this.ws = ws;
    this.timeoutDefectoMs = timeoutDefectoMs;

    ws.addEventListener("message", (ev) => {
      const dataStr = typeof ev.data === "string" ? ev.data : String(ev.data ?? "");
      if (Buffer.byteLength(dataStr, "utf8") > MAX_BYTES_MENSAJE_CDP) {
        return;
      }
      let msg: unknown;
      try {
        msg = JSON.parse(dataStr);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;
      const obj = msg as Record<string, unknown>;
      if (typeof obj.id === "number") {
        const pend = this.pendientes.get(obj.id);
        if (!pend) return;
        this.pendientes.delete(obj.id);
        clearTimeout(pend.timer);
        if (obj.error && typeof obj.error === "object") {
          const errObj = obj.error as Record<string, unknown>;
          pend.reject(new Error(`CDP error ${String(errObj.code ?? "")}: ${String(errObj.message ?? "desconocido")}`));
        } else {
          pend.resolve((obj.result as Record<string, unknown>) ?? {});
        }
        return;
      }
      if (typeof obj.method === "string") {
        const set = this.oyentes.get(obj.method);
        if (set) {
          const params = (obj.params && typeof obj.params === "object" ? obj.params : {}) as Record<string, unknown>;
          const sid = typeof obj.sessionId === "string" ? obj.sessionId : undefined;
          for (const fn of [...set]) {
            try {
              fn(params, sid);
            } catch {
              // Aislar oyentes de eventos CDP
            }
          }
        }
      }
    });

    const alCerrar = (motivo: string) => {
      this.cerrado = true;
      for (const [id, pend] of this.pendientes) {
        this.pendientes.delete(id);
        clearTimeout(pend.timer);
        pend.reject(new Error(motivo));
      }
    };
    ws.addEventListener("close", () => alCerrar("conexión WebSocket CDP cerrada"));
    ws.addEventListener("error", () => alCerrar("error en WebSocket CDP"));
  }

  static async conectar(wsUrl: string, timeoutMs = TIMEOUT_COMANDO_CDP_DEFECTO_MS): Promise<ClienteCdpWebSocket> {
    const val = validarEndpointCdpLoopback(wsUrl);
    if (!val.valido || !val.normalizado || !val.normalizado.startsWith("ws://")) {
      throw new Error(`wsUrl CDP rechazado (debe ser ws://127.0.0.1 o ws://[::1]): ${val.motivo ?? wsUrl}`);
    }
    const timeout = Math.max(500, Math.min(TIMEOUT_COMANDO_CDP_TECHO_MS, timeoutMs));
    const ws = new globalThis.WebSocket(val.normalizado);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error(`timeout conectando WebSocket CDP (${timeout} ms)`));
      }, timeout);
      const ok = () => {
        clearTimeout(timer);
        resolve();
      };
      const fail = () => {
        clearTimeout(timer);
        reject(new Error("falló apertura de WebSocket CDP loopback"));
      };
      ws.addEventListener("open", ok, { once: true });
      ws.addEventListener("error", fail, { once: true });
      ws.addEventListener("close", fail, { once: true });
    });

    return new ClienteCdpWebSocket(val.normalizado, ws, timeout);
  }

  on(metodo: string, fn: (params: Record<string, unknown>, sessionId?: string) => void): () => void {
    let set = this.oyentes.get(metodo);
    if (!set) {
      set = new Set();
      this.oyentes.set(metodo, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  onSession(sessionId: string, metodo: string, fn: (params: Record<string, unknown>) => void): () => void {
    return this.on(metodo, (params, sid) => {
      if (sid === sessionId) fn(params);
    });
  }

  esperarEvento(metodo: string, timeoutMs = 8000, sessionId?: string): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`timeout esperando evento CDP ${metodo}`));
      }, timeoutMs);
      const off = this.on(metodo, (params, sid) => {
        if (sessionId !== undefined && sid !== sessionId) return;
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  async enviar(
    metodo: string,
    params: Readonly<Record<string, unknown>> = {},
    timeoutMs?: number,
    sessionId?: string,
  ): Promise<Record<string, unknown>> {
    if (this.cerrado) {
      throw new Error("cliente CDP ya cerrado");
    }
    if (typeof metodo !== "string" || !/^[A-Za-z][A-Za-z0-9]*\.[A-Za-z][A-Za-z0-9]*$/.test(metodo)) {
      throw new Error(`método CDP inválido: ${String(metodo)}`);
    }
    if (esMetodoCdpProhibido(metodo)) {
      throw new Error(`método CDP prohibido por política de seguridad (0 cookies/credenciales): ${metodo}`);
    }
    const id = this.nextId++;
    const limite = Math.max(200, Math.min(TIMEOUT_COMANDO_CDP_TECHO_MS, timeoutMs ?? this.timeoutDefectoMs));
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendientes.delete(id);
        reject(new Error(`timeout en comando CDP ${metodo} (${limite} ms)`));
      }, limite);
      this.pendientes.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify(sessionId ? { id, method: metodo, params, sessionId } : { id, method: metodo, params }));
      } catch (err) {
        this.pendientes.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  cerrar(): void {
    if (this.cerrado) return;
    this.cerrado = true;
    for (const [id, pend] of this.pendientes) {
      this.pendientes.delete(id);
      clearTimeout(pend.timer);
      pend.reject(new Error("cliente CDP cerrado"));
    }
    this.oyentes.clear();
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

// =====================================================================================================================
// 2. Sesión Viva CDP de 4 Peldaños (`SesionCdpReal`)
// =====================================================================================================================

// Función ejecutada en página (solo lectura) para inspeccionar visibilidad real CSS/rect y metadatos sin leer contraseñas
const FN_INSPECCIONAR_NODO_DOM_SEGURA = `function() {
  const el = this instanceof Element ? this : this && this.parentElement ? this.parentElement : null;
  if (!el) return null;
  const esOcultoEstilo = (node) => {
    let cur = node;
    while (cur && cur.nodeType === 1) {
      if (cur.hasAttribute("hidden") || cur.hasAttribute("inert")) return true;
      const ariaH = cur.getAttribute("aria-hidden");
      if (ariaH && ariaH.trim().toLowerCase() === "true") return true;
      const cs = window.getComputedStyle(cur);
      if (!cs) break;
      if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return true;
      const op = parseFloat(cs.opacity);
      if (Number.isFinite(op) && op <= 0.01) return true;
      const fs = parseFloat(cs.fontSize);
      if (Number.isFinite(fs) && fs < 2) return true;
      if (cs.color === "transparent" || cs.color === "rgba(0, 0, 0, 0)") return true;
      const cp = (cs.clipPath || "").toLowerCase();
      if (cp.includes("circle(0") || cp.includes("inset(100%") || cp.includes("inset(50%")) return true;
      const tr = (cs.transform || "").toLowerCase();
      if (tr === "matrix(0, 0, 0, 0, 0, 0)") return true;
      const rCur = cur.getBoundingClientRect();
      if ((rCur.width <= 1 && rCur.height <= 1) && (cs.overflow === "hidden" || cs.overflow === "clip")) return true;
      if (cur === document.body || cur === document.documentElement) break;
      cur = cur.parentElement;
    }
    return false;
  };

  const rect = el.getBoundingClientRect();
  const fueraPantalla = rect.width <= 0 || rect.height <= 0 || rect.right <= 0 || rect.bottom <= 0 || rect.left > Math.max(window.innerWidth, 1280) + 4000;
  const csSelf = window.getComputedStyle(el);
  const oculto = esOcultoEstilo(el) || fueraPantalla;
  const tag = (el.tagName || "").toLowerCase();
  const typeAttr = (el.getAttribute("type") || "").toLowerCase();
  const acAttr = (el.getAttribute("autocomplete") || "").toLowerCase();
  const nameAttr = el.getAttribute("name") || "";
  const idAttr = el.getAttribute("id") || "";
  const ariaLabel = el.getAttribute("aria-label") || "";
  const placeholder = el.getAttribute("placeholder") || "";
  const titleAttr = el.getAttribute("title") || "";
  const metaSens = [typeAttr, acAttr, nameAttr, idAttr, ariaLabel, placeholder, titleAttr].join(" ").toLowerCase();
  const esSensible =
    typeAttr === "password" ||
    /(?:password|passwd|pwd|cc-number|cc-csc|cc-exp|cvv|cvc|one-time-code|otp|totp|pin|token|secret|tarjeta|contrase|clave|iban|ssn)/.test(metaSens);

  let valorSeguro = undefined;
  if (!esSensible && (tag === "input" || tag === "textarea" || tag === "select")) {
    if (typeof el.value === "string") valorSeguro = el.value.slice(0, 120);
  }
  const opcionesSelect = tag === "select"
    ? Array.from(el.options || []).slice(0, 12).map((o) => (o.textContent || o.value || "").trim().slice(0, 64))
    : undefined;

  return {
    oculto,
    etiqueta: tag,
    rolAttr: (el.getAttribute("role") || "").toLowerCase() || undefined,
    tipoInput: typeAttr || undefined,
    name: nameAttr || undefined,
    id: idAttr || undefined,
    href: el.getAttribute("href") || undefined,
    autocomplete: acAttr || undefined,
    ariaLabel: ariaLabel || undefined,
    placeholder: placeholder || undefined,
    title: titleAttr || undefined,
    valor: valorSeguro,
    protegido: esSensible,
    deshabilitado: Boolean(el.disabled) || el.getAttribute("aria-disabled") === "true",
    rect: {
      ancho: Math.round(rect.width),
      alto: Math.round(rect.height),
      x: Math.round(rect.left),
      y: Math.round(rect.top),
    },
    opacity: Number.isFinite(parseFloat(csSelf.opacity)) ? parseFloat(csSelf.opacity) : 1,
    opcionesSelect,
  };
}`;

// Sonda de solo lectura de herramientas W3C WebMCP (`document.modelContext` / `navigator.modelContext`)
const EXPR_SONDA_WEBMCP = `(() => {
  const ctx = (typeof navigator !== "undefined" && navigator.modelContext) || (typeof document !== "undefined" && document.modelContext);
  if (!ctx || typeof ctx !== "object") return { disponible: false, origen: window.location.origin, herramientas: [] };
  let lista = [];
  if (typeof ctx.listTools === "function") lista = ctx.listTools();
  else if (typeof ctx.getTools === "function") lista = ctx.getTools();
  else if (Array.isArray(ctx.tools)) lista = ctx.tools;
  else if (ctx._tools instanceof Map) lista = Array.from(ctx._tools.values());
  else if (Array.isArray(ctx._tools)) lista = ctx._tools;
  if (!Array.isArray(lista)) lista = [];
  const norm = lista.slice(0, 64).map((t) => {
    if (!t || typeof t !== "object") return null;
    const ann = t.anotaciones || t.annotations || undefined;
    const anotaciones = ann && typeof ann === "object" ? {
      ...(typeof (ann.soloLectura ?? ann.readOnlyHint) === "boolean" ? { soloLectura: Boolean(ann.soloLectura ?? ann.readOnlyHint) } : {}),
      ...(typeof (ann.destructiva ?? ann.destructiveHint) === "boolean" ? { destructiva: Boolean(ann.destructiva ?? ann.destructiveHint) } : {}),
      ...(typeof (ann.mundoAbierto ?? ann.openWorldHint) === "boolean" ? { mundoAbierto: Boolean(ann.mundoAbierto ?? ann.openWorldHint) } : {}),
      ...(typeof (ann.idempotente ?? ann.idempotentHint) === "boolean" ? { idempotente: Boolean(ann.idempotente ?? ann.idempotentHint) } : {}),
    } : undefined;
    return {
      nombre: String(t.nombre ?? t.name ?? ""),
      descripcion: String(t.descripcion ?? t.description ?? ""),
      esquemaEntrada: t.esquemaEntrada ?? t.inputSchema ?? null,
      ...(anotaciones ? { anotaciones } : {}),
      origen: String(t.origen ?? window.location.origin),
    };
  }).filter(Boolean);
  return { disponible: true, origen: window.location.origin, herramientas: norm };
})()`;

const ROLES_AX_MAPA: Readonly<Record<string, string>> = {
  button: "button",
  link: "link",
  textbox: "textbox",
  searchbox: "searchbox",
  combobox: "combobox",
  listbox: "listbox",
  option: "option",
  checkbox: "checkbox",
  radio: "radio",
  switch: "switch",
  tab: "tab",
  menuitem: "menuitem",
  slider: "slider",
  spinbutton: "spinbutton",
  heading: "h2",
  statictext: "text",
};

const ROLES_INTERACTIVOS_CDP = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "option",
  "checkbox",
  "radio",
  "switch",
  "tab",
  "menuitem",
  "slider",
  "spinbutton",
]);

const ETIQUETAS_EXCLUIDAS_REFS = new Set([
  "head",
  "script",
  "style",
  "noscript",
  "template",
  "meta",
  "link",
  "iframe",
  "object",
  "embed",
  "applet",
  "canvas",
  "svg",
  "audio",
  "video",
  "source",
  "track",
]);

async function verificarBaseTmpCdp(): Promise<string> {
  const realTmp = await realpath("/tmp");
  const st = await lstat(realTmp);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error("directorio /tmp inválido para perfil efímero CDP");
  }
  return realTmp;
}

function sanearUrlTelemetriaSinQuery(urlCruda: string): string {
  try {
    const u = new URL(urlCruda);
    return redactarSecretosEcosistema(`${u.origin}${u.pathname}`).slice(0, 220);
  } catch {
    return redactarSecretosEcosistema(String(urlCruda).split(/[?#]/)[0] ?? "").slice(0, 220);
  }
}

/**
 * Extrae y destila el árbol AX real + inspección DOM fail-closed sobre cualquier `ClienteCdpWebSocket`
 * (sesión principal o `sessionId` aplanado de un `BrowserContext` aislado en `PoolPestanasCdp`).
 */
export async function extraerArbolRefsEnClienteCdp(params: {
  readonly cliente: ClienteCdpWebSocket;
  readonly sessionId?: string;
  readonly urlReal: string;
  readonly tituloFallback: string;
  readonly esPaginaLoopbackPrueba: boolean;
  readonly techoTokens?: number;
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly ahora?: () => Date;
}): Promise<{
  readonly snapshot: SnapshotArbolRefs;
  readonly tituloDom: string;
  readonly compresionHtmlReal: CompresionHtmlReal;
  readonly backendPorRef: Map<string, number>;
}> {
  const { cliente, sessionId } = params;
  const ahora = params.ahora ?? (() => new Date());

  const metricasDomEval = await cliente.enviar(
    "Runtime.evaluate",
    {
      expression: "({ bytesHtml: document.documentElement ? document.documentElement.outerHTML.length : 0, titulo: document.title || '' })",
      returnByValue: true,
    },
    undefined,
    sessionId,
  );
  const mDom = (metricasDomEval.result as { value?: { bytesHtml?: number; titulo?: string } } | undefined)?.value;
  const bytesHtmlCrudo = Math.max(1, Number(mDom?.bytesHtml ?? 1));
  const tituloDom = redactarSecretosEcosistema(String(mDom?.titulo ?? params.tituloFallback)).slice(0, 160);

  const axRes = await cliente.enviar("Accessibility.getFullAXTree", {}, undefined, sessionId);
  const nodosAx = Array.isArray(axRes.nodes) ? (axRes.nodes as AxNodeCdp[]) : [];

  const domInfoPorBackend = new Map<number, InspeccionDomNodoCdp>();
  const idsUnicos: number[] = [];
  const vistosBackend = new Set<number>();
  const agregarSiCabe = (n: AxNodeCdp): boolean => {
    if (typeof n.backendDOMNodeId !== "number" || vistosBackend.has(n.backendDOMNodeId)) return false;
    vistosBackend.add(n.backendDOMNodeId);
    idsUnicos.push(n.backendDOMNodeId);
    return idsUnicos.length >= MAX_NODOS_AX_INSPECCIONAR;
  };

  for (const n of nodosAx) {
    if (n.ignored) continue;
    const rolRaw = String(n.role?.value ?? "").toLowerCase();
    const rolMapeadoRaw = ROLES_AX_MAPA[rolRaw] ?? rolRaw;
    if (ROLES_INTERACTIVOS_CDP.has(rolMapeadoRaw) || rolRaw === "heading" || rolRaw === "statictext") {
      if (agregarSiCabe(n)) break;
    }
  }
  if (idsUnicos.length < MAX_NODOS_AX_INSPECCIONAR) {
    for (const n of nodosAx) {
      if (n.ignored) continue;
      const rolRaw = String(n.role?.value ?? "").toLowerCase();
      if (!rolRaw || rolRaw === "rootwebarea" || rolRaw === "none" || rolRaw === "inlinetextbox" || rolRaw === "region") continue;
      if (agregarSiCabe(n)) break;
    }
  }

  for (const backendNodeId of idsUnicos) {
    try {
      const resNode = await cliente.enviar("DOM.resolveNode", { backendNodeId }, undefined, sessionId);
      const objectId = (resNode.object as { objectId?: string } | undefined)?.objectId;
      if (!objectId) continue;
      try {
        const callRes = await cliente.enviar(
          "Runtime.callFunctionOn",
          {
            objectId,
            functionDeclaration: FN_INSPECCIONAR_NODO_DOM_SEGURA,
            returnByValue: true,
          },
          undefined,
          sessionId,
        );
        const info = (callRes.result as { value?: InspeccionDomNodoCdp | null } | undefined)?.value;
        if (info && typeof info === "object") {
          domInfoPorBackend.set(backendNodeId, info);
        }
      } finally {
        void cliente.enviar("Runtime.releaseObject", { objectId }, undefined, sessionId).catch(() => {});
      }
    } catch {
      // Nodo desmontado o sin objeto DOM directo
    }
  }

  const nodosHijos: NodoDomAxCrudo[] = [];
  const ordenBackendInteractivos: number[] = [];
  const backendYaEmitido = new Set<number>();

  for (const n of nodosAx) {
    const rolRaw = String(n.role?.value ?? "").toLowerCase();
    if (!rolRaw || rolRaw === "rootwebarea" || rolRaw === "none" || rolRaw === "inlinetextbox") continue;
    if (typeof n.backendDOMNodeId !== "number") continue;
    const infoDom = domInfoPorBackend.get(n.backendDOMNodeId);
    if (!infoDom) continue;

    const rolMapeado = infoDom.rolAttr && ROLES_INTERACTIVOS_CDP.has(infoDom.rolAttr)
      ? infoDom.rolAttr
      : ROLES_AX_MAPA[rolRaw] ?? rolRaw;

    const ocultoEfectivo =
      Boolean(n.ignored) ||
      infoDom.oculto ||
      infoDom.rect.ancho <= 0 ||
      infoDom.rect.alto <= 0 ||
      !Number.isFinite(infoDom.opacity) ||
      infoDom.opacity <= 0.01 ||
      ETIQUETAS_EXCLUIDAS_REFS.has(infoDom.etiqueta) ||
      (infoDom.etiqueta === "input" && infoDom.tipoInput === "hidden");

    if (ocultoEfectivo) {
      if (infoDom.oculto && !backendYaEmitido.has(n.backendDOMNodeId)) {
        backendYaEmitido.add(n.backendDOMNodeId);
        nodosHijos.push({
          etiqueta: infoDom.etiqueta || "div",
          rol: rolMapeado,
          oculto: true,
          rect: infoDom.rect,
          opacity: infoDom.opacity,
        });
      }
      continue;
    }

    if (ROLES_INTERACTIVOS_CDP.has(rolMapeado)) {
      if (backendYaEmitido.has(n.backendDOMNodeId) || ordenBackendInteractivos.length >= 250) continue;
      backendYaEmitido.add(n.backendDOMNodeId);
      ordenBackendInteractivos.push(n.backendDOMNodeId);
      const axNombre = typeof n.name?.value === "string" ? n.name.value : undefined;
      const axValor = !infoDom.protegido && typeof n.value?.value === "string" ? n.value.value : undefined;
      nodosHijos.push({
        etiqueta: infoDom.etiqueta || rolMapeado,
        rol: rolMapeado,
        nombre: axNombre || infoDom.ariaLabel || infoDom.placeholder,
        valor: infoDom.protegido ? undefined : (infoDom.valor ?? axValor),
        tipoInput: infoDom.tipoInput,
        name: infoDom.name,
        id: infoDom.id,
        href: infoDom.href,
        autocomplete: infoDom.autocomplete,
        ariaLabel: infoDom.ariaLabel,
        placeholder: infoDom.placeholder,
        title: infoDom.title,
        protegido: infoDom.protegido,
        deshabilitado: infoDom.deshabilitado,
        rect: infoDom.rect,
        opacity: infoDom.opacity,
        ...(infoDom.opcionesSelect ? { opcionesSelect: infoDom.opcionesSelect } : {}),
      });
      continue;
    }

    if (rolRaw === "heading") {
      const txt = typeof n.name?.value === "string" ? n.name.value.trim() : "";
      if (txt) nodosHijos.push({ etiqueta: "h2", texto: txt });
    } else if (rolRaw === "statictext") {
      const txt = typeof n.name?.value === "string" ? n.name.value.trim() : "";
      if (txt && infoDom.etiqueta !== "button" && infoDom.etiqueta !== "a" && infoDom.etiqueta !== "option") {
        nodosHijos.push({ etiqueta: "p", texto: txt });
      }
    }
  }

  const raizCruda: NodoDomAxCrudo = {
    etiqueta: "document",
    rol: "document",
    hijos: nodosHijos,
  };

  const uReal = new URL(params.urlReal);
  const urlGob = params.esPaginaLoopbackPrueba
    ? `https://${DOMINIO_PRUEBA_LOOPBACK_INTERNO}${uReal.pathname}${uReal.search}`
    : uReal.toString();

  const snapshot = await destilarArbolAxARefs(raizCruda, {
    url: urlGob,
    tituloFallback: tituloDom,
    techoTokens: params.techoTokens ?? 1200,
    resolverDns: params.esPaginaLoopbackPrueba ? async () => ["93.184.216.34"] : params.resolverDns,
    usarDnsSistema: params.esPaginaLoopbackPrueba ? false : params.usarDnsSistema ?? false,
    ahora,
  });

  const backendPorRef = new Map<string, number>();
  for (const ref of snapshot.referencias) {
    const mRef = /^@e([1-9]\d*)$/.exec(ref.ref);
    const idxReal = mRef ? Number.parseInt(mRef[1]!, 10) - 1 : -1;
    const bId = idxReal >= 0 ? ordenBackendInteractivos[idxReal] : undefined;
    if (typeof bId === "number") {
      backendPorRef.set(ref.ref, bId);
    }
  }

  const tokensHtmlCrudo = Math.max(1, Math.ceil(bytesHtmlCrudo / 4));
  const tokensSnapshot = Math.max(1, estimarTokensTexto(snapshot.snapshotTexto));
  const compresionHtmlReal: CompresionHtmlReal = {
    bytesHtmlCrudo,
    tokensHtmlCrudo,
    tokensSnapshot,
    ratioCompresionHtml: Number((tokensHtmlCrudo / tokensSnapshot).toFixed(2)),
  };

  return { snapshot, tituloDom, compresionHtmlReal, backendPorRef };
}

export class SesionCdpReal {
  readonly endpointHttp: string;
  readonly browserWsUrl: string;
  readonly tipoMotor: TipoMotorCdpDescubierto;
  readonly dirPerfilEfimero: string | null;
  readonly dirPerfilPersistente: string | null;

  private readonly cliente: ClienteCdpWebSocket;
  private readonly procesoChrome: ChildProcess | null;
  private readonly opciones: OpcionesSesionCdpReal;
  private readonly motorCapInterno: MotorCapacidadesObjeto;
  private readonly capLoopbackInterna: CapacidadObjeto | null;
  private readonly ahora: () => Date;

  private cerrada = false;
  private colaNavegacion: Promise<void> = Promise.resolve();
  private urlActual = "about:blank";
  private tituloActual = "";
  private esPaginaLoopbackPrueba = false;
  private modoTurboActivo = false;
  private snapshotAnterior: SnapshotArbolRefs | null = null;
  private ultimoSnapshot: SnapshotArbolRefs | null = null;
  private backendPorRef = new Map<string, number>();
  private motorWebMcpActual: MotorWebMcpNativo | null = null;
  private pausadaPorTraspaso = false;
  private motivoTraspasoActual: MotivoTraspasoHumano | null = null;
  private ultimaTarjetaTraspasoId: string | null = null;
  private readonly erroresConsola: EventoConsolaTelemetriaCdp[] = [];
  private readonly excepcionesPagina: string[] = [];
  private readonly fallosHttp: EventoFalloHttpTelemetriaCdp[] = [];
  private readonly solicitudesActivas = new Set<string>();
  private totalPeticionesRed = 0;
  private readonly targetIdPropio: string | null;

  private constructor(params: {
    readonly endpointHttp: string;
    readonly browserWsUrl: string;
    readonly tipoMotor: TipoMotorCdpDescubierto;
    readonly cliente: ClienteCdpWebSocket;
    readonly procesoChrome: ChildProcess | null;
    readonly dirPerfilEfimero: string | null;
    readonly dirPerfilPersistente?: string | null;
    readonly targetIdPropio?: string | null;
    readonly opciones: OpcionesSesionCdpReal;
  }) {
    this.endpointHttp = params.endpointHttp;
    this.browserWsUrl = params.browserWsUrl;
    this.tipoMotor = params.tipoMotor;
    this.cliente = params.cliente;
    this.procesoChrome = params.procesoChrome;
    this.dirPerfilEfimero = params.dirPerfilEfimero;
    this.dirPerfilPersistente = params.dirPerfilPersistente ?? null;
    this.targetIdPropio = params.targetIdPropio ?? null;
    this.opciones = params.opciones;
    this.modoTurboActivo = params.opciones.modoTurbo === true;
    this.ahora = params.opciones.ahora ?? (() => new Date());

    this.registrarListenersTelemetria();

    if (params.opciones.motorCapacidades) {
      this.motorCapInterno = params.opciones.motorCapacidades;
      this.capLoopbackInterna = null;
    } else {
      this.motorCapInterno = new MotorCapacidadesObjeto({
        parLlaves: generarParLlavesCapacidad(`cdp-cap-${randomBytes(4).toString("hex")}`),
        resolverDns: async () => ["93.184.216.34"],
        ahora: () => this.ahora().getTime(),
      });
      this.capLoopbackInterna = params.opciones.permitirLoopbackPruebas
        ? this.motorCapInterno.emitirCapacidadRaiz({
            titular: "cdp-loopback-prueba",
            recurso: {
              tipo: "http-dominio",
              dominios: [DOMINIO_PRUEBA_LOOPBACK_INTERNO],
              metodos: ["GET", "POST"],
              puertos: [443],
            },
            ttlMs: 30 * 60 * 1000,
          })
        : null;
    }
  }

  /**
   * Lanza un proceso Chrome 158 Headless aislado con perfil efímero `0700` en `/tmp/esme-cdp-*`
   * o se conecta a un endpoint CDP loopback explícito aprobado por el usuario.
   */
  static async iniciar(opciones: OpcionesSesionCdpReal = {}): Promise<SesionCdpReal> {
    if (
      !opciones ||
      typeof opciones !== "object" ||
      Array.isArray(opciones) ||
      Object.getOwnPropertyNames(opciones).some((k) => k === "__proto__" || k === "constructor" || k === "prototype")
    ) {
      throw new Error("opciones de SesionCdpReal inválidas");
    }

    const timeoutCmd = Math.max(
      1000,
      Math.min(TIMEOUT_COMANDO_CDP_TECHO_MS, opciones.timeoutComandoMs ?? TIMEOUT_COMANDO_CDP_DEFECTO_MS),
    );

    // Modo A: Conectar a endpoint CDP loopback ya existente (exige aprobación explícita del usuario)
    if (opciones.endpointCdpExistente !== undefined) {
      if (opciones.perfilPersistenteDir !== undefined) {
        throw new Error("endpointCdpExistente y perfilPersistenteDir son mutuamente excluyentes");
      }
      if (opciones.aprobacionUsuarioNavegadorReal !== true) {
        throw new Error("conectar a endpointCdpExistente exige aprobacionUsuarioNavegadorReal: true");
      }
      const valEp = validarEndpointCdpLoopback(opciones.endpointCdpExistente);
      if (!valEp.valido || !valEp.normalizado || !valEp.normalizado.startsWith("http://")) {
        throw new Error(`endpointCdpExistente rechazado: ${valEp.motivo ?? opciones.endpointCdpExistente}`);
      }
      const uEp = new URL(valEp.normalizado);
      const encontrados = await descubrirEndpointsCdpLoopback({
        host: uEp.hostname === "::1" || uEp.hostname === "[::1]" ? "[::1]" : "127.0.0.1",
        puertos: [Number.parseInt(uEp.port, 10)],
        timeoutMs: 2000,
      });
      if (encontrados.length === 0) {
        throw new Error(`no se encontró navegador CDP activo en ${valEp.normalizado}`);
      }
      const ep = encontrados[0]!;
      // NUNCA secuestrar una pestaña visible del usuario: crear siempre un target propio silencioso `background: true`
      // que se cierra limpiamente al terminar `cerrar()`, sin robar el foco ni interrumpir al usuario.
      const { pageWs, targetId } = await SesionCdpReal.crearTargetSegundoPlano(ep.webSocketDebuggerUrl, timeoutCmd);
      const cliente = await ClienteCdpWebSocket.conectar(pageWs, timeoutCmd);
      try {
        await SesionCdpReal.habilitarDominiosBase(
          cliente,
          opciones.permitirLoopbackPruebas === true,
          opciones.modoTurbo === true,
        );
      } catch (err) {
        cliente.cerrar();
        await SesionCdpReal.cerrarTargetRemotoSilencioso(ep.webSocketDebuggerUrl, targetId);
        throw err;
      }
      return new SesionCdpReal({
        endpointHttp: ep.endpointHttp,
        browserWsUrl: ep.webSocketDebuggerUrl,
        tipoMotor: ep.tipoMotor,
        cliente,
        procesoChrome: null,
        dirPerfilEfimero: null,
        dirPerfilPersistente: null,
        targetIdPropio: targetId,
        opciones,
      });
    }

    // Modo B: Lanzar Chrome Headless aislado con perfil persistente propio validado O perfil efímero `0700` en `/tmp/esme-cdp-*`
    const binSolicitado = opciones.binarioChrome ?? "/usr/bin/google-chrome";
    const valBin = await validarBinarioChromePermitido(binSolicitado);
    if (!valBin.valido || !valBin.rutaReal) {
      throw new Error(valBin.motivo ?? "no se encontró binario Chrome permitido");
    }

    let dirPerfil: string;
    let esPerfilPersistente = false;
    if (opciones.perfilPersistenteDir !== undefined) {
      const { validarYPrepararPerfilPropioNavegador } = await import("./perfil-y-absorbedor.js");
      const preparado = validarYPrepararPerfilPropioNavegador(opciones.perfilPersistenteDir, {
        ahora: opciones.ahora,
      });
      dirPerfil = preparado.rutaReal;
      esPerfilPersistente = true;
    } else {
      const baseTmp = await verificarBaseTmpCdp();
      dirPerfil = await mkdtemp(path.join(baseTmp, "esme-cdp-"));
      await chmod(dirPerfil, 0o700);
    }

    const argsChrome = [
      "--headless=new",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      `--user-data-dir=${dirPerfil}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--disable-translate",
      "--metrics-recording-only",
      "--mute-audio",
      "--disable-gpu",
      "--window-size=1280,800",
      "about:blank",
    ];

    let proc: ChildProcess | null = null;
    try {
      proc = spawn(valBin.rutaReal, argsChrome, {
        shell: false,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: "/usr/bin:/bin",
          HOME: dirPerfil,
          XDG_CONFIG_HOME: dirPerfil,
          XDG_CACHE_HOME: dirPerfil,
          LANG: "C.UTF-8",
        },
      });

      const browserWsUrl = await new Promise<string>((resolve, reject) => {
        let stderrAcum = "";
        let resuelto = false;
        const timer = setTimeout(() => {
          if (!resuelto) {
            resuelto = true;
            reject(new Error(`timeout lanzando Chrome Headless (${TIMEOUT_LANZAR_CHROME_MS} ms)`));
          }
        }, TIMEOUT_LANZAR_CHROME_MS);

        const revisar = (chunk: Buffer | string) => {
          if (resuelto) return;
          stderrAcum += typeof chunk === "string" ? chunk : chunk.toString("utf8");
          if (stderrAcum.length > 32 * 1024) stderrAcum = stderrAcum.slice(-16 * 1024);
          const m = /DevTools listening on (ws:\/\/(?:127\.0\.0\.1|\[::1\]):\d{4,5}\/devtools\/browser\/[A-Za-z0-9._-]+)/.exec(
            stderrAcum,
          );
          if (m?.[1]) {
            resuelto = true;
            clearTimeout(timer);
            resolve(m[1]);
          }
        };

        proc!.stderr?.on("data", revisar);
        proc!.once("error", (err) => {
          if (!resuelto) {
            resuelto = true;
            clearTimeout(timer);
            reject(err);
          }
        });
        proc!.once("exit", (code) => {
          if (!resuelto) {
            resuelto = true;
            clearTimeout(timer);
            reject(new Error(`Chrome terminó prematuramente (exit ${String(code)})`));
          }
        });
      });

      const uBrowser = new URL(browserWsUrl);
      const endpointHttp = `http://${uBrowser.hostname}:${uBrowser.port}`;
      const pageWs = await SesionCdpReal.resolverPageWs(endpointHttp, browserWsUrl, timeoutCmd);
      const cliente = await ClienteCdpWebSocket.conectar(pageWs, timeoutCmd);
      await SesionCdpReal.habilitarDominiosBase(
        cliente,
        opciones.permitirLoopbackPruebas === true,
        opciones.modoTurbo === true,
      );

      return new SesionCdpReal({
        endpointHttp,
        browserWsUrl,
        tipoMotor: "chrome",
        cliente,
        procesoChrome: proc,
        dirPerfilEfimero: esPerfilPersistente ? null : dirPerfil,
        dirPerfilPersistente: esPerfilPersistente ? dirPerfil : null,
        opciones,
      });
    } catch (err) {
      if (proc) {
        if (typeof proc.pid === "number" && proc.pid > 0) {
          try {
            process.kill(-proc.pid, "SIGKILL");
          } catch {
            try {
              proc.kill("SIGKILL");
            } catch {
              // ignore
            }
          }
        } else if (proc.exitCode === null) {
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
      }
      if (!esPerfilPersistente) {
        await rm(dirPerfil, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => {});
      }
      throw err;
    }
  }

  private static async resolverPageWs(endpointHttp: string, browserWs: string, timeoutMs: number): Promise<string> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), Math.min(timeoutMs, 3000));
    try {
      const res = await fetch(`${endpointHttp}/json/list`, {
        method: "GET",
        redirect: "error",
        signal: ac.signal,
      });
      if (res.ok) {
        const lista = (await res.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(lista)) {
          const pag = lista.find((t) => t?.type === "page" && typeof t.webSocketDebuggerUrl === "string");
          if (pag && typeof pag.webSocketDebuggerUrl === "string") {
            const val = validarEndpointCdpLoopback(pag.webSocketDebuggerUrl);
            if (val.valido && val.normalizado) return val.normalizado;
          }
        }
      }
    } catch {
      // Fallback: crear target `about:blank` desde el browser WS
    } finally {
      clearTimeout(timer);
    }

    const cliBrowser = await ClienteCdpWebSocket.conectar(browserWs, timeoutMs);
    try {
      const created = await cliBrowser.enviar("Target.createTarget", { url: "about:blank", background: true }, timeoutMs);
      const targetId = String(created.targetId ?? "");
      const u = new URL(browserWs);
      const candidate = `ws://${u.hostname}:${u.port}/devtools/page/${targetId}`;
      const val = validarEndpointCdpLoopback(candidate);
      if (!val.valido || !val.normalizado) throw new Error("targetId CDP inválido");
      return val.normalizado;
    } finally {
      cliBrowser.cerrar();
    }
  }

  private static async crearTargetSegundoPlano(
    browserWs: string,
    timeoutMs: number,
  ): Promise<{ readonly pageWs: string; readonly targetId: string }> {
    const cliBrowser = await ClienteCdpWebSocket.conectar(browserWs, timeoutMs);
    try {
      const created = await cliBrowser.enviar("Target.createTarget", { url: "about:blank", background: true }, timeoutMs);
      const targetId = String(created.targetId ?? "");
      if (!targetId) throw new Error("no se pudo crear pestaña en segundo plano vía CDP");
      const u = new URL(browserWs);
      const candidate = `ws://${u.hostname}:${u.port}/devtools/page/${targetId}`;
      const val = validarEndpointCdpLoopback(candidate);
      if (!val.valido || !val.normalizado) throw new Error("targetId CDP inválido");
      return { pageWs: val.normalizado, targetId };
    } finally {
      cliBrowser.cerrar();
    }
  }

  private static async cerrarTargetRemotoSilencioso(browserWs: string, targetId: string): Promise<void> {
    if (!targetId) return;
    try {
      const cliBrowser = await ClienteCdpWebSocket.conectar(browserWs, 2000);
      try {
        await cliBrowser.enviar("Target.closeTarget", { targetId }, 2000);
      } finally {
        cliBrowser.cerrar();
      }
    } catch {
      // ignore si el navegador o target ya cerró
    }
  }

  private static async habilitarDominiosBase(
    cliente: ClienteCdpWebSocket,
    permitirLoopbackPruebas = false,
    modoTurbo = false,
  ): Promise<void> {
    await cliente.enviar("Page.enable");
    await cliente.enviar("DOM.enable");
    await cliente.enviar("Runtime.enable");
    await cliente.enviar("Accessibility.enable");
    await cliente.enviar("Log.enable").catch(() => {});
    // Emular foco interno en pestañas `background: true` para hidratar SPAs (X, Notion, Linear) sin robar jamás el foco real del usuario
    await cliente.enviar("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    // Bloquear a nivel de pila de red de Chromium subrecursos/redirecciones hacia metadata, file:// y redes internas (+ Modo Turbo opcional)
    await cliente.enviar("Network.enable").catch(() => {});
    const patronesBloqueados = construirPatronesBloqueoRedCdp(permitirLoopbackPruebas, modoTurbo);
    await cliente.enviar("Network.setBlockedURLs", { urls: patronesBloqueados }).catch(() => {});
  }

  private registrarListenersTelemetria(): void {
    const MAX_RING = 64;
    const empujarRing = <T>(arr: T[], item: T) => {
      arr.push(item);
      if (arr.length > MAX_RING) arr.shift();
    };

    this.cliente.on("Runtime.consoleAPICalled", (p) => {
      const tipo = String(p.type ?? "log").toLowerCase();
      if (tipo !== "error" && tipo !== "warning") return;
      const args = Array.isArray(p.args) ? (p.args as Array<{ value?: unknown; description?: string }>) : [];
      const txtBruto = args
        .map((a) => (a.value !== undefined ? String(a.value) : String(a.description ?? "")))
        .join(" ")
        .trim();
      if (!txtBruto) return;
      empujarRing(this.erroresConsola, {
        nivel: tipo === "error" ? "error" : "warning",
        texto: redactarSecretosEcosistema(txtBruto).slice(0, 280),
        en: this.ahora().toISOString(),
      });
    });

    this.cliente.on("Runtime.exceptionThrown", (p) => {
      const det = (p.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined);
      const txt = redactarSecretosEcosistema(String(det?.exception?.description ?? det?.text ?? "excepción de página")).slice(0, 280);
      empujarRing(this.excepcionesPagina, txt);
    });

    this.cliente.on("Log.entryAdded", (p) => {
      const entry = (p.entry as { level?: string; text?: string } | undefined);
      if (!entry || (entry.level !== "error" && entry.level !== "warning")) return;
      const txt = redactarSecretosEcosistema(String(entry.text ?? "")).trim().slice(0, 280);
      if (!txt) return;
      empujarRing(this.erroresConsola, {
        nivel: entry.level === "error" ? "error" : "warning",
        texto: txt,
        en: this.ahora().toISOString(),
      });
    });

    this.cliente.on("Network.requestWillBeSent", (p) => {
      const reqId = typeof p.requestId === "string" ? p.requestId : "";
      if (!reqId) return;
      this.totalPeticionesRed += 1;
      if (this.solicitudesActivas.size < 256) {
        this.solicitudesActivas.add(reqId);
      }
    });

    this.cliente.on("Network.loadingFinished", (p) => {
      if (typeof p.requestId === "string") this.solicitudesActivas.delete(p.requestId);
    });

    this.cliente.on("Network.loadingFailed", (p) => {
      if (typeof p.requestId === "string") this.solicitudesActivas.delete(p.requestId);
    });

    this.cliente.on("Network.responseReceived", (p) => {
      const resp = (p.response as { status?: number; url?: string } | undefined);
      if (!resp || typeof resp.status !== "number" || resp.status < 400) return;
      empujarRing(this.fallosHttp, {
        urlSinQuery: sanearUrlTelemetriaSinQuery(String(resp.url ?? "")),
        estadoHttp: resp.status,
        ...(typeof p.type === "string" ? { tipoRecurso: p.type.slice(0, 32) } : {}),
        en: this.ahora().toISOString(),
      });
    });
  }

  private reiniciarTelemetriaPagina(): void {
    this.erroresConsola.length = 0;
    this.excepcionesPagina.length = 0;
    this.fallosHttp.length = 0;
    this.solicitudesActivas.clear();
  }

  obtenerSnapshotAnterior(): SnapshotArbolRefs | null {
    return this.snapshotAnterior;
  }

  obtenerMapaBackendRefs(): ReadonlyMap<string, number> {
    return new Map(this.backendPorRef);
  }

  estaDirectLawActiva(): boolean {
    return this.opciones.verificarDirectLaw?.() === true;
  }

  estaModoTurboActivo(): boolean {
    return this.modoTurboActivo;
  }

  obtenerConfigSeguridad(): {
    readonly permitirLoopbackPruebas: boolean;
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema: boolean;
    readonly motorCapacidades: MotorCapacidadesObjeto;
    readonly capacidadPestana?: CapacidadObjeto;
    readonly verificarDirectLaw?: () => boolean;
    readonly ahora: () => Date;
  } {
    return {
      permitirLoopbackPruebas: this.opciones.permitirLoopbackPruebas === true,
      ...(this.opciones.resolverDns ? { resolverDns: this.opciones.resolverDns } : {}),
      usarDnsSistema: this.opciones.usarDnsSistema ?? false,
      motorCapacidades: this.motorCapInterno,
      ...(this.obtenerCapacidadActiva() ? { capacidadPestana: this.obtenerCapacidadActiva() } : {}),
      ...(this.opciones.verificarDirectLaw ? { verificarDirectLaw: this.opciones.verificarDirectLaw } : {}),
      ahora: this.ahora,
    };
  }

  /** Activa o desactiva el Modo Turbo (trackers/anuncios/fonts/media) conservando intactas todas las reglas anti-SSRF. */
  async aplicarModoTurbo(activo: boolean): Promise<void> {
    if (this.cerrada) throw new Error("sesión CDP cerrada");
    if (this.pausadaPorTraspaso) throw new Error("sesión pausada por traspaso humano: aplicarModoTurbo bloqueado");
    if (this.estaDirectLawActiva()) throw new Error("Direct Law activa: aplicarModoTurbo bloqueado");
    this.modoTurboActivo = Boolean(activo);
    const patrones = construirPatronesBloqueoRedCdp(this.opciones.permitirLoopbackPruebas === true, this.modoTurboActivo);
    await this.cliente.enviar("Network.setBlockedURLs", { urls: patrones });
  }

  /** Devuelve telemetría saneada de la página actual (errores de consola/excepciones/HTTP >= 400, 0 secretos/headers Auth). */
  obtenerTelemetriaPagina(): TelemetriaPaginaCdp {
    return {
      ok: true,
      url: sanearUrlTelemetriaSinQuery(this.urlActual),
      erroresConsola: [...this.erroresConsola],
      excepcionesPagina: [...this.excepcionesPagina],
      fallosHttp: [...this.fallosHttp],
      solicitudesEnVuelo: this.solicitudesActivas.size,
      totalPeticionesRed: this.totalPeticionesRed,
    };
  }

  /** Obtiene las dimensiones actuales del viewport en Chrome sin modificar el DOM. */
  async obtenerDimensionesViewport(): Promise<{ readonly ancho: number; readonly alto: number }> {
    if (this.cerrada) return { ancho: 1280, alto: 800 };
    const ev = await this.cliente.enviar("Runtime.evaluate", {
      expression: "({ ancho: Math.max(1, Math.round(window.innerWidth || 1280)), alto: Math.max(1, Math.round(window.innerHeight || 800)) })",
      returnByValue: true,
    });
    const v = (ev.result as { value?: { ancho?: number; alto?: number } } | undefined)?.value;
    return {
      ancho: typeof v?.ancho === "number" && Number.isFinite(v.ancho) && v.ancho > 0 ? v.ancho : 1280,
      alto: typeof v?.alto === "number" && Number.isFinite(v.alto) && v.alto > 0 ? v.alto : 800,
    };
  }

  /** Extrae coordenadas reales (`DOM.getBoxModel` sin mutar DOM) para un `@eN` del snapshot vigente. */
  async obtenerCajaDomPorRef(ref: string): Promise<CajaDomRefCdp | null> {
    if (this.cerrada) return null;
    const backendNodeId = this.backendPorRef.get(ref);
    if (typeof backendNodeId !== "number") return null;
    try {
      const box = await this.cliente.enviar("DOM.getBoxModel", { backendNodeId });
      const model = box.model as { border?: number[]; content?: number[] } | undefined;
      const quad = Array.isArray(model?.border) && model.border.length >= 8
        ? model.border
        : Array.isArray(model?.content) && model.content.length >= 8
          ? model.content
          : null;
      if (quad) {
        const xs = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
        const ys = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const width = Math.round(maxX - minX);
        const height = Math.round(maxY - minY);
        if (width > 0 && height > 0 && Number.isFinite(minX) && Number.isFinite(minY)) {
          return { x: Math.round(minX), y: Math.round(minY), width, height };
        }
      }
    } catch {
      // Fallback de solo lectura a `getBoundingClientRect()`
    }
    try {
      const resolved = await this.cliente.enviar("DOM.resolveNode", { backendNodeId });
      const objectId = (resolved.object as { objectId?: string } | undefined)?.objectId;
      if (!objectId) return null;
      try {
        const r = await this.cliente.enviar("Runtime.callFunctionOn", {
          objectId,
          functionDeclaration: "function() { const b = this.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height) }; }",
          returnByValue: true,
        });
        const v = (r.result as { value?: CajaDomRefCdp } | undefined)?.value;
        if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.width > 0 && v.height > 0) {
          return v;
        }
      } finally {
        void this.cliente.enviar("Runtime.releaseObject", { objectId }).catch(() => {});
      }
    } catch {
      // Nodo desmontado
    }
    return null;
  }

  /** Firma ligera de solo lectura del estado DOM para espera inteligente de estabilidad (0 acceso a passwords/cookies). */
  async obtenerFirmaEstabilidadDom(): Promise<{ readonly readyState: string; readonly elementos: number; readonly longitudTexto: number }> {
    if (this.cerrada) return { readyState: "closed", elementos: 0, longitudTexto: 0 };
    const ev = await this.cliente.enviar("Runtime.evaluate", {
      expression: "({ readyState: document.readyState || 'loading', elementos: document.getElementsByTagName('*').length, longitudTexto: document.body ? (document.body.innerText || '').length : 0 })",
      returnByValue: true,
    });
    const v = (ev.result as { value?: { readyState?: string; elementos?: number; longitudTexto?: number } } | undefined)?.value;
    return {
      readyState: String(v?.readyState ?? "loading"),
      elementos: Number(v?.elementos ?? 0),
      longitudTexto: Number(v?.longitudTexto ?? 0),
    };
  }

  /**
   * Lee únicamente texto REALMENTE VISIBLE de la página (excluyendo `display:none`, `visibility:hidden`,
   * `opacity <= 0.01`, `font-size < 2`, `color:transparent`, `clip-path`, `1px×1px overflow:hidden`,
   * `hidden`/`inert`/`aria-hidden`, fuera de pantalla e inputs/scripts/styles) envuelto en frontera hostil.
   */
  async obtenerTextoVisibleSeguro(): Promise<DatosHostilesEnvueltos> {
    if (this.cerrada) {
      throw new Error("sesión CDP cerrada: lectura de texto visible bloqueada");
    }
    if (this.pausadaPorTraspaso) {
      throw new Error(`sesión pausada por traspaso humano (${this.motivoTraspasoActual ?? "control-humano"}): lectura de texto visible bloqueada`);
    }
    if (this.estaDirectLawActiva()) {
      throw new Error("Direct Law activa: lectura de texto visible bloqueada");
    }
    const ev = await this.cliente.enviar("Runtime.evaluate", {
      expression: `(() => {
        if (!document.body) return "";
        const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "IFRAME", "OBJECT", "EMBED", "SVG", "CANVAS", "INPUT", "TEXTAREA", "SELECT", "OPTION"]);
        const esElemOculto = (el) => {
          if (!el || el.nodeType !== 1) return true;
          let cur = el;
          while (cur && cur.nodeType === 1) {
            if (SKIP_TAGS.has(cur.tagName)) return true;
            if (cur.hasAttribute("hidden") || cur.hasAttribute("inert")) return true;
            const ah = cur.getAttribute("aria-hidden");
            if (ah && ah.trim().toLowerCase() === "true") return true;
            const cs = window.getComputedStyle(cur);
            if (!cs) break;
            if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return true;
            const op = parseFloat(cs.opacity);
            if (Number.isFinite(op) && op <= 0.01) return true;
            const fs = parseFloat(cs.fontSize);
            if (Number.isFinite(fs) && fs < 2) return true;
            if (cs.color === "transparent" || cs.color === "rgba(0, 0, 0, 0)") return true;
            const cp = (cs.clipPath || "").toLowerCase();
            if (cp.includes("circle(0") || cp.includes("inset(100%") || cp.includes("inset(50%")) return true;
            const tr = (cs.transform || "").toLowerCase();
            if (tr === "matrix(0, 0, 0, 0, 0, 0)") return true;
            const rCur = cur.getBoundingClientRect();
            if ((rCur.width <= 1 && rCur.height <= 1) && (cs.overflow === "hidden" || cs.overflow === "clip")) return true;
            if (cur === document.body || cur === document.documentElement) break;
            cur = cur.parentElement;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0 || rect.right <= 0 || rect.bottom <= 0 || rect.left > Math.max(window.innerWidth || 1280, 1280) + 4000) {
            return true;
          }
          return false;
        };
        const partes = [];
        let total = 0;
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let nodo;
        while ((nodo = walker.nextNode()) && total < 8192) {
          const val = (nodo.nodeValue || "").replace(/\\s+/g, " ").trim();
          if (!val) continue;
          const padre = nodo.parentElement;
          if (!padre || esElemOculto(padre)) continue;
          partes.push(val);
          total += val.length + 1;
        }
        return partes.join(" ").slice(0, 8192);
      })()`,
      returnByValue: true,
    });
    const txt = redactarSecretosEcosistema(String((ev.result as { value?: unknown } | undefined)?.value ?? ""));
    return envolverDatosHostiles(txt, 8192);
  }

  estado(): {
    readonly activa: boolean;
    readonly endpointHttp: string;
    readonly tipoMotor: TipoMotorCdpDescubierto;
    readonly urlActual: string;
    readonly tituloActual: string;
    readonly pausadaPorTraspaso: boolean;
    readonly motivoTraspasoActual: MotivoTraspasoHumano | null;
    readonly totalRefsActuales: number;
    readonly totalWebMcpTools: number;
    readonly perfilPersistente: boolean;
    readonly dirPerfilPersistente: string | null;
  } {
    return {
      activa: !this.cerrada,
      endpointHttp: this.endpointHttp,
      tipoMotor: this.tipoMotor,
      urlActual: this.urlActual,
      tituloActual: this.tituloActual,
      pausadaPorTraspaso: this.pausadaPorTraspaso,
      motivoTraspasoActual: this.motivoTraspasoActual,
      totalRefsActuales: this.ultimoSnapshot?.referencias.length ?? 0,
      totalWebMcpTools: this.motorWebMcpActual?.listarHerramientas().length ?? 0,
      perfilPersistente: this.dirPerfilPersistente !== null,
      dirPerfilPersistente: this.dirPerfilPersistente,
    };
  }

  /**
   * Desplaza la página activa vía CDP `Input.dispatchMouseEvent({ type: "mouseWheel" })` acotado y fail-closed.
   * Bloqueado en `cerrada`, `pausadaPorTraspaso` y `Direct Law`.
   */
  async desplazarPaginaCdp(
    deltaY = 720,
    opcionesScroll: { readonly deltaX?: number; readonly pausaMs?: number } = {},
  ): Promise<ResultadoDesplazamientoCdp> {
    if (this.cerrada) {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: "sesión CDP cerrada: desplazamiento bloqueado",
      };
    }
    if (this.estaDirectLawActiva()) {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: "Direct Law activa: desplazamiento autónomo bloqueado",
      };
    }
    if (this.pausadaPorTraspaso) {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: `sesión pausada por traspaso humano (${this.motivoTraspasoActual ?? "control-humano"}): desplazamiento bloqueado`,
      };
    }
    if (this.urlActual === "about:blank") {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: "no hay página activa cargada para desplazar",
      };
    }
    if (typeof deltaY !== "number" || !Number.isFinite(deltaY) || deltaY === 0 || Math.abs(deltaY) > 4000) {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: "deltaY inválido (debe ser número finito no nulo entre -4000 y 4000 px)",
      };
    }
    const deltaX = opcionesScroll.deltaX ?? 0;
    if (typeof deltaX !== "number" || !Number.isFinite(deltaX) || Math.abs(deltaX) > 4000) {
      return {
        ok: false,
        deltaY: 0,
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: "deltaX inválido (debe ser número finito entre -4000 y 4000 px)",
      };
    }
    const pausaMs = Math.max(0, Math.min(1500, Math.floor(opcionesScroll.pausaMs ?? 120)));

    const leerMetricasScroll = async () => {
      const ev = await this.cliente.enviar("Runtime.evaluate", {
        expression: `(() => {
          const de = document.documentElement;
          const b = document.body;
          const altoDoc = Math.max(de ? de.scrollHeight : 0, b ? b.scrollHeight : 0, window.innerHeight || 800);
          return {
            scrollY: Math.round(window.scrollY || window.pageYOffset || 0),
            altoDocumento: Math.round(altoDoc),
            altoViewport: Math.max(1, Math.round(window.innerHeight || 800)),
            anchoViewport: Math.max(1, Math.round(window.innerWidth || 1280)),
          };
        })()`,
        returnByValue: true,
      });
      const v = (ev.result as { value?: { scrollY?: number; altoDocumento?: number; altoViewport?: number; anchoViewport?: number } } | undefined)?.value;
      return {
        scrollY: Number(v?.scrollY ?? 0),
        altoDocumento: Number(v?.altoDocumento ?? 800),
        altoViewport: Number(v?.altoViewport ?? 800),
        anchoViewport: Number(v?.anchoViewport ?? 1280),
      };
    };

    try {
      const antes = await leerMetricasScroll();
      const dy = Math.round(deltaY);
      const dx = Math.round(deltaX);
      let via = "mouseWheel";
      try {
        await this.cliente.enviar(
          "Input.dispatchMouseEvent",
          {
            type: "mouseWheel",
            x: Math.max(10, Math.round(antes.anchoViewport / 2)),
            y: Math.max(10, Math.round(antes.altoViewport / 2)),
            deltaX: dx,
            deltaY: dy,
          },
          3500,
        );
      } catch {
        // En pestañas Chrome `background: true`, mouseWheel puede expirar en compositor inactivo: fallback determinista sin robar foco
        via = "scrollBy-background";
        await this.cliente.enviar("Runtime.evaluate", {
          expression: `window.scrollBy(${dx}, ${dy}); true;`,
          returnByValue: true,
        });
      }
      if (pausaMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, pausaMs));
      }
      let despues = await leerMetricasScroll();
      if (via === "mouseWheel" && dy !== 0 && despues.scrollY === antes.scrollY && antes.scrollY + antes.altoViewport < antes.altoDocumento - 4) {
        via = "scrollBy-background";
        await this.cliente.enviar("Runtime.evaluate", {
          expression: `window.scrollBy(${dx}, ${dy}); true;`,
          returnByValue: true,
        });
        if (pausaMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, Math.min(250, pausaMs)));
        }
        despues = await leerMetricasScroll();
      }
      const alFinal = despues.scrollY + despues.altoViewport >= despues.altoDocumento - 4;
      return {
        ok: true,
        deltaY: dy,
        scrollYAnterior: antes.scrollY,
        scrollYActual: despues.scrollY,
        altoDocumento: despues.altoDocumento,
        altoViewport: despues.altoViewport,
        alFinal,
        motivo: `desplazamiento CDP ${via} aplicado (${antes.scrollY}px -> ${despues.scrollY}px)`,
      };
    } catch (err) {
      return {
        ok: false,
        deltaY: Math.round(deltaY),
        scrollYAnterior: 0,
        scrollYActual: 0,
        altoDocumento: 0,
        altoViewport: 0,
        alFinal: false,
        motivo: `error en desplazamiento CDP mouseWheel: ${redactarSecretosEcosistema((err as Error).message)}`,
      };
    }
  }

  obtenerUltimoSnapshot(): SnapshotArbolRefs | null {
    return this.ultimoSnapshot;
  }

  listarHerramientasWebMcp(): readonly HerramientaWebMcpValidada[] {
    return this.motorWebMcpActual?.listarHerramientas() ?? [];
  }

  private origenParaGobernanza(urlReal: string): { readonly origenGob: string; readonly urlGob: string } {
    if (this.esPaginaLoopbackPrueba) {
      const u = new URL(urlReal);
      return {
        origenGob: `https://${DOMINIO_PRUEBA_LOOPBACK_INTERNO}`,
        urlGob: `https://${DOMINIO_PRUEBA_LOOPBACK_INTERNO}${u.pathname}${u.search}`,
      };
    }
    const u = new URL(urlReal);
    return { origenGob: u.origin.toLowerCase(), urlGob: u.toString() };
  }

  private obtenerCapacidadActiva(capacidadOverride?: CapacidadObjeto): CapacidadObjeto | undefined {
    return capacidadOverride ?? this.opciones.capacidadPestana ?? this.capLoopbackInterna ?? undefined;
  }

  /** Emite un traspaso humano explícito deteniendo la automatización y creando tarjeta en `BandejaTeNecesita`. */
  traspasarAHumano(motivo: MotivoTraspasoHumano, detalle?: string): {
    readonly traspasado: true;
    readonly motivo: MotivoTraspasoHumano;
    readonly instruccionHumana: string;
    readonly tarjetaBandeja?: TarjetaBandeja;
  } {
    this.pausadaPorTraspaso = true;
    this.motivoTraspasoActual = motivo;
    const instruccionHumana = redactarSecretosEcosistema(
      detalle?.trim() ||
        `Automatización pausada por «${motivo}» en ${this.urlActual}: continúa tú en el navegador (Esme nunca evade CAPTCHAs, passkeys, 2FA ni pagos).`,
    ).slice(0, 320);

    const tarjetaBandeja = this.opciones.bandeja
      ? this.opciones.bandeja.crearTarjeta({
          titulo: `Control humano requerido (${motivo}) en navegador`,
          porque: instruccionHumana,
          riesgo: motivo === "pago" ? "critico" : "alto",
          irreversible: motivo === "pago",
          origen: { tipo: "sistema", referenciaId: `navegador-cdp:${motivo}` },
          ttlMs: 15 * 60 * 1000,
        })
      : undefined;
    this.ultimaTarjetaTraspasoId = tarjetaBandeja?.id ?? null;

    return {
      traspasado: true,
      motivo,
      instruccionHumana,
      ...(tarjetaBandeja ? { tarjetaBandeja } : {}),
    };
  }

  /** Reanuda la sesión tras resolución humana aprobada en `BandejaTeNecesita` (fail-closed si fue rechazada o pendiente). */
  reanudarTrasTraspaso(tarjetaId?: string): { readonly ok: boolean; readonly motivo: string } {
    if (!this.pausadaPorTraspaso) return { ok: true, motivo: "la sesión no estaba pausada" };
    if (this.opciones.bandeja && this.ultimaTarjetaTraspasoId) {
      const idObjetivo = tarjetaId ?? this.ultimaTarjetaTraspasoId;
      if (idObjetivo !== this.ultimaTarjetaTraspasoId) {
        return { ok: false, motivo: `tarjetaId «${idObjetivo}» no coincide con el traspaso pendiente «${this.ultimaTarjetaTraspasoId}»` };
      }
      const t = this.opciones.bandeja.obtenerTarjeta(idObjetivo);
      if (!t || t.estado !== "hecho") {
        return { ok: false, motivo: `tarjeta de traspaso «${idObjetivo}» no aprobada en BandejaTeNecesita (estado: ${t?.estado ?? "inexistente"})` };
      }
      const acc = t.ultimaDecision?.accion;
      if (acc !== "permitir-una-vez" && acc !== "permitir-siempre") {
        return { ok: false, motivo: `tarjeta «${idObjetivo}» no tiene decisión de permiso aprobada (acción: ${String(acc)})` };
      }
    }
    this.pausadaPorTraspaso = false;
    this.motivoTraspasoActual = null;
    this.ultimaTarjetaTraspasoId = null;
    return { ok: true, motivo: "sesión CDP reanudada tras control humano" };
  }

  /**
   * Navega a una URL validada anti-SSRF + `CapacidadObjeto`, descubre Peldaño 0 (`WebMCP`)
   * y extrae Peldaño 1 (`@e1..@eN` con comprobación real de visibilidad en Chrome).
   * Serializa llamadas concurrentes sobre la pestaña activa para evitar `net::ERR_ABORTED` o carreras de snapshot.
   */
  async navegar(
    urlCruda: string,
    opcionesNav: { readonly capacidadPestana?: CapacidadObjeto; readonly techoTokens?: number } = {},
  ): Promise<ResultadoNavegacionCdp> {
    const tarea = this.colaNavegacion.then(
      () => this.navegarInterno(urlCruda, opcionesNav),
      () => this.navegarInterno(urlCruda, opcionesNav),
    );
    this.colaNavegacion = tarea.then(
      () => undefined,
      () => undefined,
    );
    return await tarea;
  }

  private async navegarInterno(
    urlCruda: string,
    opcionesNav: { readonly capacidadPestana?: CapacidadObjeto; readonly techoTokens?: number } = {},
  ): Promise<ResultadoNavegacionCdp> {
    if (this.cerrada) {
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: this.pausadaPorTraspaso,
        motivo: "sesión CDP cerrada",
      };
    }
    if (this.opciones.verificarDirectLaw?.()) {
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: this.pausadaPorTraspaso,
        motivo: "Direct Law activa: navegación autónoma bloqueada",
      };
    }
    if (this.pausadaPorTraspaso) {
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: true,
        traspasoHumano: { requerido: true, motivo: this.motivoTraspasoActual ?? "login" },
        motivo: `sesión pausada por traspaso humano (${this.motivoTraspasoActual ?? "control-humano"})`,
      };
    }

    const valUrl = await validarUrlNavegacionCdp(urlCruda, {
      permitirLoopbackPruebas: this.opciones.permitirLoopbackPruebas === true,
      resolverDns: this.opciones.resolverDns,
      usarDnsSistema: this.opciones.usarDnsSistema ?? false,
    });
    if (!valUrl.permitida || !valUrl.urlNormalizada) {
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: false,
        motivo: valUrl.motivo ?? "URL bloqueada por anti-SSRF",
      };
    }

    // Verificar CapacidadObjeto (`http-dominio`) si hay capacidad en modo público
    const cap = this.obtenerCapacidadActiva(opcionesNav.capacidadPestana);
    if (!valUrl.esLoopbackPrueba && cap) {
      const auth = await this.motorCapInterno.autorizarOperacion(cap, {
        tipo: "http-dominio",
        url: valUrl.urlNormalizada,
        metodo: "GET",
      });
      if (!auth.permitido) {
        return {
          ok: false,
          urlFinal: this.urlActual,
          titulo: this.tituloActual,
          peldanoUsado: 2,
          webmcpTools: [],
          pausadaPorTraspaso: false,
          motivo: `capacidad WIT/seL4 rechazó navegación: ${auth.motivo}`,
        };
      }
    }

    const limpiarEstadoPagina = (): void => {
      this.snapshotAnterior = null;
      this.ultimoSnapshot = null;
      this.backendPorRef.clear();
      this.motorWebMcpActual = null;
    };
    this.reiniciarTelemetriaPagina();

    // Sonda pre-vuelo de redirecciones HTTP (`redirect: "manual"`, máx 3 saltos) para bloquear 302->169.254.169.254 ANTES de que Chrome abra el socket
    try {
      let urlSonda = valUrl.urlNormalizada;
      for (let salto = 0; salto < 3; salto++) {
        const ac = new AbortController();
        const tSonda = setTimeout(() => ac.abort(), 1500);
        let resp: Response;
        try {
          resp = await fetch(urlSonda, { method: "HEAD", redirect: "manual", signal: ac.signal });
        } finally {
          clearTimeout(tSonda);
        }
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) break;
          let destinoRedir: string;
          try {
            destinoRedir = new URL(loc, urlSonda).toString();
          } catch {
            limpiarEstadoPagina();
            return {
              ok: false,
              urlFinal: "about:blank",
              titulo: "",
              peldanoUsado: 2,
              webmcpTools: [],
              pausadaPorTraspaso: false,
              motivo: "redirección HTTP malformada bloqueada por anti-SSRF",
            };
          }
          const valRedir = await validarUrlNavegacionCdp(destinoRedir, {
            permitirLoopbackPruebas: this.opciones.permitirLoopbackPruebas === true,
            resolverDns: this.opciones.resolverDns,
            usarDnsSistema: this.opciones.usarDnsSistema ?? false,
          });
          if (!valRedir.permitida || !valRedir.urlNormalizada) {
            await this.cliente.enviar("Page.navigate", { url: "about:blank" }).catch(() => {});
            this.urlActual = "about:blank";
            this.tituloActual = "";
            limpiarEstadoPagina();
            return {
              ok: false,
              urlFinal: "about:blank",
              titulo: "",
              peldanoUsado: 2,
              webmcpTools: [],
              pausadaPorTraspaso: false,
              motivo: `redirección HTTP bloqueada por anti-SSRF: ${valRedir.motivo ?? destinoRedir}`,
            };
          }
          if (!valRedir.esLoopbackPrueba && cap) {
            const authRedir = await this.motorCapInterno.autorizarOperacion(cap, {
              tipo: "http-dominio",
              url: valRedir.urlNormalizada,
              metodo: "GET",
            });
            if (!authRedir.permitido) {
              await this.cliente.enviar("Page.navigate", { url: "about:blank" }).catch(() => {});
              this.urlActual = "about:blank";
              this.tituloActual = "";
              limpiarEstadoPagina();
              return {
                ok: false,
                urlFinal: "about:blank",
                titulo: "",
                peldanoUsado: 2,
                webmcpTools: [],
                pausadaPorTraspaso: false,
                motivo: `redirección fuera de capacidad WIT/seL4: ${authRedir.motivo}`,
              };
            }
          }
          urlSonda = valRedir.urlNormalizada;
          continue;
        }
        break;
      }
    } catch {
      // Si el servidor no soporta HEAD o no responde al pre-vuelo, `Network.setBlockedURLs` + validación post-carga siguen activos
    }

    // Navegar con espera acotada de carga real en Chrome
    const cargaPromise = this.cliente.esperarEvento("Page.loadEventFired", 8000).catch(() => ({}));
    let resNav: Record<string, unknown>;
    try {
      resNav = await this.cliente.enviar("Page.navigate", { url: valUrl.urlNormalizada });
    } catch (err) {
      limpiarEstadoPagina();
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: false,
        motivo: `navegación bloqueada o expirada en Chrome: ${redactarSecretosEcosistema((err as Error).message)}`,
      };
    }
    if (typeof resNav.errorText === "string" && resNav.errorText) {
      limpiarEstadoPagina();
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: false,
        motivo: `error de navegación Chrome: ${resNav.errorText}`,
      };
    }
    await cargaPromise;

    // Verificar URL final tras posibles redirecciones (anti-SSRF redirect defense + re-autorización CapacidadObjeto)
    const metaEval = await this.cliente.enviar("Runtime.evaluate", {
      expression: "({ url: window.location.href, titulo: document.title || '' })",
      returnByValue: true,
    });
    const metaVal = (metaEval.result as { value?: { url?: string; titulo?: string } } | undefined)?.value;
    const urlFinal = typeof metaVal?.url === "string" ? metaVal.url : valUrl.urlNormalizada;
    const tituloFinal = redactarSecretosEcosistema(String(metaVal?.titulo ?? "")).slice(0, 160);

    const valFinal = await validarUrlNavegacionCdp(urlFinal, {
      permitirLoopbackPruebas: this.opciones.permitirLoopbackPruebas === true,
      resolverDns: this.opciones.resolverDns,
      usarDnsSistema: this.opciones.usarDnsSistema ?? false,
    });
    if (!valFinal.permitida || !valFinal.urlNormalizada) {
      await this.cliente.enviar("Page.navigate", { url: "about:blank" }).catch(() => {});
      this.urlActual = "about:blank";
      this.tituloActual = "";
      limpiarEstadoPagina();
      return {
        ok: false,
        urlFinal: "about:blank",
        titulo: "",
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: false,
        motivo: `redirección bloqueada por anti-SSRF hacia destino prohibido: ${valFinal.motivo}`,
      };
    }
    if (!valFinal.esLoopbackPrueba && cap) {
      const authFinal = await this.motorCapInterno.autorizarOperacion(cap, {
        tipo: "http-dominio",
        url: valFinal.urlNormalizada,
        metodo: "GET",
      });
      if (!authFinal.permitido) {
        await this.cliente.enviar("Page.navigate", { url: "about:blank" }).catch(() => {});
        this.urlActual = "about:blank";
        this.tituloActual = "";
        limpiarEstadoPagina();
        return {
          ok: false,
          urlFinal: "about:blank",
          titulo: "",
          peldanoUsado: 2,
          webmcpTools: [],
          pausadaPorTraspaso: false,
          motivo: `redirección final fuera de capacidad WIT/seL4: ${authFinal.motivo}`,
        };
      }
    }

    this.urlActual = valFinal.urlNormalizada;
    this.tituloActual = tituloFinal;
    this.esPaginaLoopbackPrueba = Boolean(valFinal.esLoopbackPrueba);

    // Detectar bloqueadores puros (CAPTCHA / Passkey / 2FA) para traspaso inmediato
    const senalTraspaso = detectarNecesidadTraspasoHumano({
      url: this.urlActual,
      titulo: this.tituloActual,
    });
    if (
      senalTraspaso.requiereTraspaso &&
      (senalTraspaso.motivo === "captcha" || senalTraspaso.motivo === "passkey-webauthn" || senalTraspaso.motivo === "2fa-mfa")
    ) {
      const tr = this.traspasarAHumano(senalTraspaso.motivo);
      return {
        ok: false,
        urlFinal: this.urlActual,
        titulo: this.tituloActual,
        peldanoUsado: 2,
        webmcpTools: [],
        pausadaPorTraspaso: true,
        traspasoHumano: {
          requerido: true,
          motivo: tr.motivo,
          tarjetaBandeja: tr.tarjetaBandeja,
          instruccionHumana: tr.instruccionHumana,
        },
        motivo: tr.instruccionHumana,
      };
    }

    // Extraer Peldaño 0 (WebMCP) + Peldaño 1 (@e1..@eN real desde Chrome AXTree + DOM visibilidad)
    const ext = await this.extraerArbolRefs({ techoTokens: opcionesNav.techoTokens });
    return {
      ok: ext.ok,
      urlFinal: this.urlActual,
      titulo: this.tituloActual,
      peldanoUsado: ext.webmcpTools.length > 0 ? 0 : 1,
      webmcpTools: ext.webmcpTools,
      ...(ext.snapshot ? { snapshot: ext.snapshot } : {}),
      ...(ext.compresionHtmlReal ? { compresionHtmlReal: ext.compresionHtmlReal } : {}),
      pausadaPorTraspaso: this.pausadaPorTraspaso,
      ...(ext.traspasoDetectado ? { traspasoHumano: ext.traspasoDetectado } : {}),
      motivo: ext.ok
        ? `navegación verificada (${ext.webmcpTools.length} WebMCP · ${ext.snapshot?.referencias.length ?? 0} refs @eN)`
        : ext.motivo ?? "error extrayendo árbol de accesibilidad",
    };
  }

  /**
   * Peldaño 0 — Sondea `document.modelContext` / `navigator.modelContext` en la página viva
   * y valida cada herramienta con `MotorWebMcpNativo` (`pi-schema`, anti-poisoning, anti-ReDoS).
   */
  async descubrirWebMcp(): Promise<{
    readonly disponible: boolean;
    readonly herramientas: readonly HerramientaWebMcpValidada[];
    readonly rechazadas: readonly { readonly indice: number; readonly motivo: string }[];
  }> {
    if (this.cerrada || this.urlActual === "about:blank") {
      return { disponible: false, herramientas: [], rechazadas: [] };
    }
    const evalRes = await this.cliente.enviar("Runtime.evaluate", {
      expression: EXPR_SONDA_WEBMCP,
      returnByValue: true,
    });
    const val = (evalRes.result as { value?: { disponible?: boolean; herramientas?: unknown[] } } | undefined)?.value;
    if (!val || !val.disponible || !Array.isArray(val.herramientas)) {
      this.motorWebMcpActual = null;
      return { disponible: false, herramientas: [], rechazadas: [] };
    }

    const { origenGob } = this.origenParaGobernanza(this.urlActual);
    const resolverPrueba = this.esPaginaLoopbackPrueba
      ? async () => ["93.184.216.34"] as readonly string[]
      : this.opciones.resolverDns;

    const motor = await MotorWebMcpNativo.crearParaPestana({
      origenPestana: origenGob,
      motorCapacidades: this.motorCapInterno,
      revisorCiego: this.opciones.revisorCiego,
      gestorMandatos: this.opciones.gestorMandatos,
      resolverDns: resolverPrueba,
      usarDnsSistema: this.esPaginaLoopbackPrueba ? false : this.opciones.usarDnsSistema ?? false,
      ahora: this.ahora,
    });

    const declaracionesNormalizadas: unknown[] = val.herramientas.map((h) => {
      if (!h || typeof h !== "object" || Array.isArray(h)) return h;
      const obj = h as Record<string, unknown>;
      // En modo loopback de pruebas, reasignar origen sintético verificado si coincidía exactamente con window.location.origin
      if (this.esPaginaLoopbackPrueba) {
        const uReal = new URL(this.urlActual);
        if (String(obj.origen ?? "").toLowerCase() === uReal.origin.toLowerCase()) {
          return { ...obj, origen: origenGob } as DeclaracionHerramientaWebMcpCruda;
        }
      }
      return obj;
    });

    const lote = await motor.registrarLote(declaracionesNormalizadas);
    this.motorWebMcpActual = motor;
    return {
      disponible: true,
      herramientas: lote.aceptadas,
      rechazadas: lote.rechazadas,
    };
  }

  /**
   * Invoca una herramienta Peldaño 0 (`WebMCP`) descubierta en la página viva pasando por
   * `MotorWebMcpNativo` (`pi-schema`, `CapacidadObjeto`, `RevisorCiego` + `Mandato Ed25519`, salida hostil sellada).
   */
  async invocarWebMcp(entrada: {
    readonly nombre: string;
    readonly argumentos: unknown;
    readonly capacidadPestana?: CapacidadObjeto;
    readonly intencionUsuarioOriginal?: string;
    readonly politicaRevisor?: PoliticaRevisorCiego;
    readonly mandato?: MandatoFirmadoEd25519;
    readonly categoriaMandato?: CategoriaMandato;
    readonly importeUSD?: number;
    readonly destinatario?: string;
  }): Promise<ResultadoInvocacionWebMcp> {
    if (this.cerrada) {
      throw new Error("sesión CDP cerrada: invocación WebMCP bloqueada");
    }
    if (this.pausadaPorTraspaso) {
      throw new Error(`sesión pausada por traspaso humano (${this.motivoTraspasoActual ?? "control-humano"}): invocación WebMCP bloqueada`);
    }
    if (this.opciones.verificarDirectLaw?.()) {
      throw new Error("Direct Law activa: invocación WebMCP bloqueada");
    }
    if (!this.motorWebMcpActual) {
      await this.descubrirWebMcp();
    }
    if (!this.motorWebMcpActual) {
      throw new Error("la página actual no expone herramientas WebMCP (document.modelContext)");
    }
    const cap = this.obtenerCapacidadActiva(entrada.capacidadPestana);
    if (!cap) {
      throw new Error("se requiere capacidadPestana (CapacidadObjeto) para invocar herramientas WebMCP");
    }

    return await this.motorWebMcpActual.invocarHerramienta({
      nombre: entrada.nombre,
      argumentos: entrada.argumentos,
      capacidadPestana: cap,
      intencionUsuarioOriginal: entrada.intencionUsuarioOriginal,
      politicaRevisor: entrada.politicaRevisor,
      mandato: entrada.mandato,
      categoriaMandato: entrada.categoriaMandato,
      importeUSD: entrada.importeUSD,
      destinatario: entrada.destinatario,
      ejecutor: async (argsValidados, ctx) => {
        const expr = `(async () => {
          const ctxMc = (typeof navigator !== "undefined" && navigator.modelContext) || (typeof document !== "undefined" && document.modelContext);
          if (!ctxMc) throw new Error("modelContext no disponible");
          const nombre = ${JSON.stringify(ctx.herramienta)};
          const args = ${JSON.stringify(argsValidados)};
          if (typeof ctxMc.callTool === "function") return await ctxMc.callTool(nombre, args);
          if (typeof ctxMc.invokeTool === "function") return await ctxMc.invokeTool(nombre, args);
          let lista = [];
          if (typeof ctxMc.listTools === "function") lista = ctxMc.listTools();
          else if (typeof ctxMc.getTools === "function") lista = ctxMc.getTools();
          else if (Array.isArray(ctxMc.tools)) lista = ctxMc.tools;
          else if (ctxMc._tools instanceof Map) lista = Array.from(ctxMc._tools.values());
          const tool = lista.find((t) => t && (t.nombre === nombre || t.name === nombre));
          if (!tool || typeof (tool.execute || tool.ejecutar || tool.handler) !== "function") {
            throw new Error("handler WebMCP no encontrado: " + nombre);
          }
          const fn = tool.execute || tool.ejecutar || tool.handler;
          return await fn(args);
        })()`;
        const resEval = await this.cliente.enviar("Runtime.evaluate", {
          expression: expr,
          awaitPromise: true,
          returnByValue: true,
        });
        if (resEval.exceptionDetails) {
          const desc = (resEval.exceptionDetails as { exception?: { description?: string } }).exception?.description ?? "excepción en WebMCP";
          throw new Error(desc);
        }
        return (resEval.result as { value?: unknown } | undefined)?.value;
      },
    });
  }

  /**
   * Peldaño 1 — Extrae `Accessibility.getFullAXTree` real de Chrome + comprueba visibilidad real en DOM
   * (`getComputedStyle` + `getBoundingClientRect`) y destila con `arbol-refs.ts` en `@e1..@eN`.
   */
  async extraerArbolRefs(opcionesExt: { readonly techoTokens?: number } = {}): Promise<ResultadoExtraccionRefsCdp> {
    if (this.cerrada || this.urlActual === "about:blank") {
      return {
        ok: false,
        peldanoUsado: 1,
        url: this.urlActual,
        titulo: this.tituloActual,
        webmcpTools: [],
        motivo: "no hay página cargada en la sesión CDP",
      };
    }

    const webmcp = await this.descubrirWebMcp();

    const extraido = await extraerArbolRefsEnClienteCdp({
      cliente: this.cliente,
      urlReal: this.urlActual,
      tituloFallback: this.tituloActual,
      esPaginaLoopbackPrueba: this.esPaginaLoopbackPrueba,
      techoTokens: opcionesExt.techoTokens,
      resolverDns: this.opciones.resolverDns,
      usarDnsSistema: this.opciones.usarDnsSistema,
      ahora: this.ahora,
    });

    this.tituloActual = extraido.tituloDom;
    if (this.ultimoSnapshot) {
      this.snapshotAnterior = this.ultimoSnapshot;
    }
    this.ultimoSnapshot = extraido.snapshot;
    this.backendPorRef = extraido.backendPorRef;

    // Comprobar si la página presenta señales de traspaso (informativo salvo bloqueadores puros)
    const det = detectarNecesidadTraspasoHumano({
      url: this.urlActual,
      titulo: this.tituloActual,
      etiquetasAccesibles: extraido.snapshot.referencias.map((r) => r.nombre),
    });

    return {
      ok: true,
      peldanoUsado: webmcp.herramientas.length > 0 ? 0 : 1,
      url: this.urlActual,
      titulo: this.tituloActual,
      snapshot: extraido.snapshot,
      compresionHtmlReal: extraido.compresionHtmlReal,
      webmcpTools: webmcp.herramientas,
      ...(det.requiereTraspaso ? { traspasoDetectado: { requerido: true, motivo: det.motivo } } : {}),
    };
  }

  /**
   * Click gobernado sobre `@eN` en Chrome real (`DOM.resolveNode` + `DOM.getBoxModel` + `Input.dispatchMouseEvent`)
   * pasando obligatoriamente por `arbol-refs.ts` (`RevisorCiego` + `Mandato Ed25519` / confirmación humana) + `CapacidadObjeto`.
   */
  async clickRef(
    ref: string,
    opts: {
      readonly capacidadPestana?: CapacidadObjeto;
      readonly confirmacionHumana?: ConfirmacionHumanaAccion & { readonly snapshotId?: string };
      readonly intencionUsuarioOriginal?: string;
      readonly politicaRevisor?: PoliticaRevisorCiego;
      readonly mandato?: MandatoFirmadoEd25519;
      readonly categoriaMandato?: CategoriaMandato;
      readonly importeUSD?: number;
      readonly destinatario?: string;
    } = {},
  ): Promise<ResultadoAccionCdp> {
    return await this.ejecutarAccionCdp("click", ref, undefined, opts);
  }

  /**
   * Escritura gobernada sobre `@eN` en Chrome real (`DOM.focus` + `Input.insertText`)
   * bloqueando campos sensibles (`password`, `cc-number`, `otp`, `token`) y fuga de secretos.
   */
  async escribirRef(
    ref: string,
    texto: string,
    opts: {
      readonly capacidadPestana?: CapacidadObjeto;
      readonly confirmacionHumana?: ConfirmacionHumanaAccion & { readonly snapshotId?: string };
      readonly intencionUsuarioOriginal?: string;
      readonly politicaRevisor?: PoliticaRevisorCiego;
      readonly mandato?: MandatoFirmadoEd25519;
    } = {},
  ): Promise<ResultadoAccionCdp> {
    return await this.ejecutarAccionCdp("fill", ref, texto, opts);
  }

  private async ejecutarAccionCdp(
    accion: "click" | "fill",
    ref: string,
    texto: string | undefined,
    opts: {
      readonly capacidadPestana?: CapacidadObjeto;
      readonly confirmacionHumana?: ConfirmacionHumanaAccion & { readonly snapshotId?: string };
      readonly intencionUsuarioOriginal?: string;
      readonly politicaRevisor?: PoliticaRevisorCiego;
      readonly mandato?: MandatoFirmadoEd25519;
      readonly categoriaMandato?: CategoriaMandato;
      readonly importeUSD?: number;
      readonly destinatario?: string;
    },
  ): Promise<ResultadoAccionCdp> {
    if (this.cerrada || !this.ultimoSnapshot) {
      return {
        ok: false,
        ejecutada: false,
        estado: "sin-snapshot",
        ref,
        requiereMandatoOConfirmacion: false,
        motivo: "no existe snapshot @e1 activo; navega o extrae el árbol primero",
      };
    }
    if (this.opciones.verificarDirectLaw?.()) {
      return {
        ok: false,
        ejecutada: false,
        estado: "bloqueada-direct-law",
        ref,
        requiereMandatoOConfirmacion: false,
        motivo: "Direct Law activa: 0 acciones autónomas permitidas en navegador",
      };
    }
    if (this.pausadaPorTraspaso) {
      return {
        ok: false,
        ejecutada: false,
        estado: "pausada-traspaso-humano",
        ref,
        requiereMandatoOConfirmacion: true,
        motivo: `sesión pausada por traspaso humano (${this.motivoTraspasoActual ?? "control-humano"})`,
      };
    }

    const verSnap = verificarSelloSnapshotRefs(this.ultimoSnapshot);
    if (!verSnap.valido) {
      return {
        ok: false,
        ejecutada: false,
        estado: "bloqueada-snapshot-invalido",
        ref,
        requiereMandatoOConfirmacion: false,
        motivo: `snapshot inválido: ${verSnap.motivo}`,
      };
    }

    // Verificar capacidad viva `CapacidadObjeto` (`POST` para interacciones mutadoras)
    const cap = this.obtenerCapacidadActiva(opts.capacidadPestana);
    if (!this.esPaginaLoopbackPrueba && cap) {
      const auth = await this.motorCapInterno.autorizarOperacion(cap, {
        tipo: "http-dominio",
        url: this.urlActual,
        metodo: "POST",
      });
      if (!auth.permitido) {
        return {
          ok: false,
          ejecutada: false,
          estado: "bloqueada-capacidad",
          ref,
          requiereMandatoOConfirmacion: false,
          motivo: `capacidad WIT/seL4 rechazó interacción: ${auth.motivo}`,
        };
      }
    }

    const backendNodeId = this.backendPorRef.get(ref);
    const resRef = await ejecutarAccionSobreRef(this.ultimoSnapshot, {
      accion,
      ref,
      ...(accion === "fill" ? { valor: texto } : {}),
      confirmacionHumana: opts.confirmacionHumana,
      intencionUsuarioOriginal: opts.intencionUsuarioOriginal,
      revisorCiego: this.opciones.revisorCiego,
      politicaRevisor: opts.politicaRevisor,
      gestorMandatos: this.opciones.gestorMandatos,
      mandato: opts.mandato,
      categoriaMandato: opts.categoriaMandato,
      importeUSD: opts.importeUSD,
      destinatario: opts.destinatario,
      ahora: this.ahora,
      adaptadorDom: {
        click: async () => {
          if (typeof backendNodeId !== "number") {
            throw new Error(`backendDOMNodeId no disponible para ${ref}`);
          }
          await this.cliente.enviar("DOM.scrollIntoViewIfNeeded", { backendNodeId }).catch(() => {});
          const box = await this.cliente.enviar("DOM.getBoxModel", { backendNodeId });
          const model = box.model as { content?: number[] } | undefined;
          const quad = model?.content;
          if (!Array.isArray(quad) || quad.length < 6) {
            // Fallback limpio con `DOM.resolveNode` + `click()` nativo sobre el elemento resuelto
            const resolved = await this.cliente.enviar("DOM.resolveNode", { backendNodeId });
            const objectId = (resolved.object as { objectId?: string } | undefined)?.objectId;
            if (!objectId) throw new Error(`no se pudo resolver nodo ${ref} en Chrome`);
            try {
              await this.cliente.enviar("Runtime.callFunctionOn", {
                objectId,
                functionDeclaration: "function() { this.click(); }",
              });
            } finally {
              void this.cliente.enviar("Runtime.releaseObject", { objectId }).catch(() => {});
            }
            return;
          }
          const x = Math.round((quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4);
          const y = Math.round((quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4);
          await this.cliente.enviar("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x,
            y,
            button: "left",
            clickCount: 1,
          });
          await this.cliente.enviar("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x,
            y,
            button: "left",
            clickCount: 1,
          });
        },
        fill: async (_nodo, val) => {
          if (typeof backendNodeId !== "number") {
            throw new Error(`backendDOMNodeId no disponible para ${ref}`);
          }
          await this.cliente.enviar("DOM.focus", { backendNodeId });
          const resolved = await this.cliente.enviar("DOM.resolveNode", { backendNodeId });
          const objectId = (resolved.object as { objectId?: string } | undefined)?.objectId;
          if (objectId) {
            try {
              await this.cliente.enviar("Runtime.callFunctionOn", {
                objectId,
                functionDeclaration: "function() { if ('value' in this) { this.value = ''; } }",
              });
            } finally {
              void this.cliente.enviar("Runtime.releaseObject", { objectId }).catch(() => {});
            }
          }
          await this.cliente.enviar("Input.insertText", { text: val });
        },
      },
    });

    if (!resRef.ok) {
      let traspasoInfo: { readonly motivo: MotivoTraspasoHumano; readonly tarjetaBandeja?: TarjetaBandeja } | undefined;
      if (
        resRef.estado === "requiere-confirmacion-humana" ||
        resRef.estado === "bloqueada-mandato" ||
        resRef.estado === "bloqueada-campo-sensible"
      ) {
        const mot: MotivoTraspasoHumano = resRef.estado === "bloqueada-campo-sensible" ? "login" : "pago";
        const tr = this.traspasarAHumano(mot, resRef.motivo);
        traspasoInfo = { motivo: tr.motivo, ...(tr.tarjetaBandeja ? { tarjetaBandeja: tr.tarjetaBandeja } : {}) };
      }
      return {
        ok: false,
        ejecutada: false,
        estado: resRef.estado,
        ref,
        requiereMandatoOConfirmacion:
          resRef.requiereConfirmacionHumana ||
          resRef.estado === "bloqueada-mandato" ||
          resRef.estado === "bloqueada-revisor-ciego",
        resultadoRef: resRef,
        ...(traspasoInfo ? { traspasoHumano: traspasoInfo } : {}),
        motivo: resRef.motivo,
      };
    }

    return {
      ok: true,
      ejecutada: true,
      estado: "ejecutada",
      ref,
      requiereMandatoOConfirmacion: false,
      resultadoRef: resRef,
      motivo: resRef.motivo,
    };
  }

  /** Captura PNG en memoria vía `Page.captureScreenshot` con tope estricto de bytes y sello SHA-256 (0 cookies). */
  async capturarPantalla(opcionesCap: { readonly maxBytes?: number } = {}): Promise<ResultadoCapturaPantallaCdp> {
    const capturadaEn = this.ahora().toISOString();
    if (this.cerrada) {
      return { ok: false, capturadaEn, motivo: "sesión CDP cerrada" };
    }
    if (
      this.pausadaPorTraspaso &&
      (this.motivoTraspasoActual === "login" ||
        this.motivoTraspasoActual === "2fa-mfa" ||
        this.motivoTraspasoActual === "passkey-webauthn")
    ) {
      return { ok: false, capturadaEn, motivo: `sesión pausada por traspaso de credenciales (${this.motivoTraspasoActual}): captura bloqueada` };
    }
    if (this.estaDirectLawActiva()) {
      return { ok: false, capturadaEn, motivo: "Direct Law activa: captura de pantalla bloqueada" };
    }
    const tope = Math.max(64 * 1024, Math.min(MAX_BYTES_CAPTURA_TECHO, opcionesCap.maxBytes ?? MAX_BYTES_CAPTURA_DEFECTO));
    try {
      const res = await this.cliente.enviar("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });
      const b64 = typeof res.data === "string" ? res.data : "";
      if (!b64) {
        return { ok: false, capturadaEn, motivo: "Page.captureScreenshot devolvió imagen vacía" };
      }
      const buf = Buffer.from(b64, "base64");
      if (buf.byteLength > tope) {
        return {
          ok: false,
          capturadaEn,
          motivo: `captura PNG excede límite de ${tope} bytes (${buf.byteLength} bytes)`,
        };
      }
      return {
        ok: true,
        mimeType: "image/png",
        base64: b64,
        bytes: buf.byteLength,
        sha256: sha256Hex(buf),
        capturadaEn,
        motivo: `captura PNG verificada (${buf.byteLength} bytes)`,
      };
    } catch (err) {
      return {
        ok: false,
        capturadaEn,
        motivo: `error en Page.captureScreenshot: ${redactarSecretosEcosistema((err as Error).message)}`,
      };
    }
  }

  /** Evalúa un fragmento de lectura de prueba SOLO para verificar efectos de DOM en tests, envuelto en datos hostiles. */
  async leerResumenDomHostil(selector: string): Promise<DatosHostilesEnvueltos> {
    if (!/^[a-zA-Z0-9#._\-\s[\]="':()]{1,120}$/.test(selector)) {
      throw new Error("selector de lectura inválido");
    }
    const res = await this.cliente.enviar("Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return "";
        if (el.tagName === "INPUT" && (el.type || "").toLowerCase() === "password") return "[CAMPO_SENSIBLE_BLOQUEADO]";
        return (el.textContent || "").trim().slice(0, 500);
      })()`,
      returnByValue: true,
    });
    const txt = String((res.result as { value?: unknown } | undefined)?.value ?? "");
    return envolverDatosHostiles(redactarSecretosEcosistema(txt), 1024);
  }

  /** Cierre determinista: cierra WebSocket, termina Chrome aislado (`SIGTERM` → `SIGKILL`) y elimina `/tmp/esme-cdp-*`. */
  async cerrar(): Promise<void> {
    if (this.cerrada) return;
    this.cerrada = true;
    this.cliente.cerrar();
    if (this.targetIdPropio && !this.procesoChrome) {
      await SesionCdpReal.cerrarTargetRemotoSilencioso(this.browserWsUrl, this.targetIdPropio);
    }

    if (this.procesoChrome) {
      const proc = this.procesoChrome;
      const matarGrupo = (senial: NodeJS.Signals) => {
        if (typeof proc.pid === "number" && proc.pid > 0) {
          try {
            process.kill(-proc.pid, senial);
            return;
          } catch {
            // Fallback al PID directo si el grupo ya terminó
          }
        }
        try {
          proc.kill(senial);
        } catch {
          // ignore
        }
      };

      if (proc.exitCode === null && !proc.killed) {
        matarGrupo("SIGTERM");
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            if (proc.exitCode === null) {
              matarGrupo("SIGKILL");
            }
            resolve();
          }, 2000);
          proc.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      } else {
        // Asegurar que no queden subprocesos hijos Chrome escribiendo en dirPerfilEfimero
        matarGrupo("SIGKILL");
      }
    }

    if (this.dirPerfilEfimero) {
      await rm(this.dirPerfilEfimero, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => {});
    }
  }
}

export function sanearSalidaCdp<T>(valor: T): unknown {
  return redactarObjetoEcosistema(valor);
}

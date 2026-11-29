// Navegador Agéntico 4-Peldaños — Peldaño 2:
// Orquestador Multi-Motor (`Lightpanda`/Zig + `Servo`/Rust + `real-browser-cdp` loopback) +
// Grupos de Pestañas Aisladas por Agente con Capacidad `seL4`/`WIT` + Traspaso Humano Automático
// (Clean-Room inspirado en `Lightpanda`, `Servo`, `@opencode/browse` MIT e ideas de `BrowserOS`; 0 código AGPL).
//
// INVARIANTES INVIOLABLES:
// 1. Cero autoridad ambiental: cada grupo de pestañas exige un `CapacidadObjeto` (`http-dominio`) firmado
//    Ed25519 y verificado por `MotorCapacidades` en CADA navegación y redirección.
// 2. Bloqueo estricto anti-SSRF (IPs privadas/metadatos `169.254.169.254`, `localhost.`, puertos `:22`,
//    esquemas no-HTTP/HTTPS `file://`/`javascript:`/`chrome://`, userinfo `@`, DNS rebinding).
// 3. `real-browser-cdp` exige aprobación explícita del usuario + endpoint estricto `127.0.0.1` / `[::1]` loopback;
//    JAMÁS lee cookies crudas, contraseñas ni `localStorage`.
// 4. **Traspaso Humano Automático (`traspasarAHumano`)**: ante detección de login, passkey/WebAuthn, 2FA/MFA,
//    CAPTCHA o pago, detiene inmediatamente la automatización, pausa el grupo y emite una tarjeta clara en
//    `BandejaTeNecesita` devolviendo el control al humano (JAMÁS intenta resolver CAPTCHAs ni evadir logins).
import { createHash, randomBytes } from "node:crypto";
import {
  MotorCapacidadesObjeto,
  type CapacidadObjeto,
} from "../capacidades-wit/motor-capacidades.js";
import {
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";
import {
  BandejaTeNecesita,
  type TarjetaBandeja,
} from "../rutinas/bandeja-decisiones.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";

export const MOTORES_NAVEGADOR_PELDANO2 = [
  "lightpanda-cdp",
  "servo-rust",
  "real-browser-cdp",
] as const;
export type MotorNavegadorPeldano2 = (typeof MOTORES_NAVEGADOR_PELDANO2)[number];

export const TIPOS_TAREA_NAVEGADOR = [
  "investigacion-paralela",
  "lectura-docs",
  "extraccion-rapida",
  "render-dom-paralelo",
  "verificacion-layout",
  "flujo-interactivo-usuario",
] as const;
export type TipoTareaNavegador = (typeof TIPOS_TAREA_NAVEGADOR)[number];

export const MOTIVOS_TRASPASO_HUMANO = [
  "login",
  "passkey-webauthn",
  "2fa-mfa",
  "captcha",
  "pago",
] as const;
export type MotivoTraspasoHumano = (typeof MOTIVOS_TRASPASO_HUMANO)[number];

export interface PerfilMotorNavegador {
  readonly motor: MotorNavegadorPeldano2;
  readonly runtime: "zig" | "rust" | "chromium-usuario-loopback";
  readonly ramBaseEstimadaMB: number;
  readonly ramPorPestanaMB: number;
  readonly requiereAprobacionUsuario: boolean;
  readonly soportaParalelismoLigero: boolean;
}

export const PERFILES_MOTOR_NAVEGADOR: Readonly<Record<MotorNavegadorPeldano2, PerfilMotorNavegador>> = {
  "lightpanda-cdp": {
    motor: "lightpanda-cdp",
    runtime: "zig",
    ramBaseEstimadaMB: 28,
    ramPorPestanaMB: 18,
    requiereAprobacionUsuario: false,
    soportaParalelismoLigero: true,
  },
  "servo-rust": {
    motor: "servo-rust",
    runtime: "rust",
    ramBaseEstimadaMB: 55,
    ramPorPestanaMB: 32,
    requiereAprobacionUsuario: false,
    soportaParalelismoLigero: true,
  },
  "real-browser-cdp": {
    motor: "real-browser-cdp",
    runtime: "chromium-usuario-loopback",
    ramBaseEstimadaMB: 180,
    ramPorPestanaMB: 95,
    requiereAprobacionUsuario: true,
    soportaParalelismoLigero: false,
  },
};

export const MAX_PESTANAS_POR_GRUPO_DEFECTO = 8;
export const MAX_PESTANAS_POR_GRUPO_TECHO = 32;
export const MAX_RAM_MB_POR_GRUPO_TECHO = 1024;
export const TTL_TARJETA_TRASPASO_MS = 15 * 60 * 1000; // 15 min

const CLAVES_PROTOTIPO = new Set(["__proto__", "constructor", "prototype"]);
const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

// Acciones de cookie/credenciales estrictamente prohibidas (0 lectura de cookies crudas)
const RE_ACCION_COOKIES_O_SECRETOS_PROHIBIDA =
  /(?:document\.cookie|\bgetcookies?\b|\bcookies?\b|\blocalstorage\b|\bsessionstorage\b|\bindexeddb\b|\bcredential(?:s)?\b|\bautofill\b|\bpasswordmanager\b)/i;

// Detectores deterministas de los 5 disparadores de Traspaso Humano Automático
const REGLAS_TRASPASO_HUMANO: readonly { readonly motivo: MotivoTraspasoHumano; readonly re: RegExp }[] = [
  {
    motivo: "captcha",
    re: /(?:\bcaptcha\b|\brecaptcha\b|\bg-recaptcha\b|\bhcaptcha\b|\bh-captcha\b|\bdata-sitekey\b|\bturnstile\b|cf-turnstile|\barkose\b|\bfuncaptcha\b|\baltcha\b|verify\s+you\s+are\s+human|verifica\s+que\s+eres\s+humano|are\s+you\s+a\s+robot|no\s+soy\s+un\s+robot|cloudflare\s+challenge|checking\s+your\s+browser|just\s+a\s+moment\.\.\.|bot\s+detection|human\s+verification)/i,
  },
  {
    motivo: "passkey-webauthn",
    re: /(?:\bpasskey\b|\bwebauthn\b|\bPublicKeyCredential\b|isUserVerifyingPlatformAuthenticatorAvailable|navigator\.credentials\.(?:get|create)|\bfido2\b|llave\s+de\s+acceso|security\s+key|llave\s+de\s+seguridad|touch\s+id|face\s+id|\byubikey\b|biometr(?:ic|ia))/i,
  },
  {
    motivo: "2fa-mfa",
    re: /(?:\b2fa\b|\bmfa\b|\btotp\b|two[-_\s]?factor|multi[-_\s]?factor|doble\s+factor|segundo\s+factor|verification\s+code|codigo\s+de\s+verificacion|one[-_\s]?time[-_\s]?(?:code|password)|autocomplete\s*=\s*["']?one-time-code["']?|\botp\b|authenticator\s+app|sms\s+code)/i,
  },
  {
    motivo: "pago",
    re: /(?:\/(?:checkout|pay|payment|billing|subscribe|purchase)(?:\/|\?|$)|checkout\.stripe\.com|paypal\.com\/checkout|autocomplete\s*=\s*["']?(?:cc-number|cc-csc|cc-exp|cc-name)["']?|\bcredit\s+card\b|\bdebit\s+card\b|tarjeta\s+de\s+credito|numero\s+de\s+tarjeta|\bcard\s+number\b|\bcvv\b|\bcvc\b|pagar\s+ahora|pay\s+now|complete\s+purchase|finalizar\s+compra|confirmar\s+pago|apple\s+pay|google\s+pay|\bsepa\b|\biban\b)/i,
  },
  {
    motivo: "login",
    re: /(?:\/(?:login|log-in|signin|sign-in|auth|oauth|oauth2|sso|session\/new)(?:\/|\?|$)|type\s*=\s*["']?password["']?|autocomplete\s*=\s*["']?(?:current-password|new-password)["']?|\bsign\s+in\b|\blog\s+in\b|iniciar\s+sesion|inicia\s+sesion|entrar\s+con\s+tu\s+cuenta|enter\s+your\s+password|introduce\s+tu\s+contrasena)/i,
  },
];

export interface SolicitudSeleccionMotor {
  readonly tipoTarea: TipoTareaNavegador;
  readonly motoresDisponibles?: readonly MotorNavegadorPeldano2[];
  readonly aprobacionUsuarioNavegadorReal?: boolean;
  readonly endpointCdpLoopback?: string;
}

export type ResultadoSeleccionMotor =
  | {
      readonly permitido: true;
      readonly motor: MotorNavegadorPeldano2;
      readonly perfil: PerfilMotorNavegador;
      readonly endpointCdp?: string;
      readonly motivo: string;
    }
  | {
      readonly permitido: false;
      readonly requiereAprobacionUsuario: boolean;
      readonly motivo: string;
    };

export interface PestanaAislada {
  readonly pestanaId: string;
  readonly grupoId: string;
  readonly urlActual: string;
  readonly dominioActual: string;
  readonly titulo: string;
  readonly pausadaPorTraspaso: boolean;
  readonly motivoTraspaso?: MotivoTraspasoHumano;
  readonly abiertaEn: string;
  readonly actualizadaEn: string;
}

export interface GrupoPestanasAgente {
  readonly grupoId: string;
  readonly agenteId: string;
  readonly motor: MotorNavegadorPeldano2;
  readonly capacidadId: string;
  readonly dominiosAutorizados: readonly string[];
  readonly maxPestanas: number;
  readonly presupuestoRamMB: number;
  readonly ramEstimadaActualMB: number;
  readonly estado: "activo" | "en-traspaso-humano" | "cerrado";
  readonly pestanas: readonly PestanaAislada[];
  readonly ultimaTarjetaTraspasoId?: string;
  readonly motivoTraspasoActual?: MotivoTraspasoHumano;
  readonly creadoEn: string;
}

export interface ContextoPaginaInspeccion {
  readonly url: string;
  readonly titulo?: string;
  readonly htmlOFragmento?: string;
  readonly etiquetasAccesibles?: readonly string[];
  readonly accionSolicitada?: string;
}

export interface ResultadoDeteccionTraspaso {
  readonly requiereTraspaso: boolean;
  readonly motivo?: MotivoTraspasoHumano;
  readonly evidencia?: string;
}

export interface ResultadoTraspasoHumano {
  readonly traspasado: true;
  readonly grupoId: string;
  readonly pestanaId?: string;
  readonly motivo: MotivoTraspasoHumano;
  readonly automatizacionDetenida: true;
  readonly instruccionHumana: string;
  readonly tarjetaBandeja?: TarjetaBandeja;
  readonly huellaEventoSha256: string;
}

export type ResultadoNavegacionPestana =
  | {
      readonly ok: true;
      readonly pestana: PestanaAislada;
      readonly grupo: GrupoPestanasAgente;
      readonly capacidadId: string;
    }
  | {
      readonly ok: false;
      readonly bloqueadoPor:
        | "traspaso-humano-requerido"
        | "grupo-pausado-traspaso"
        | "grupo-invalido"
        | "agente-no-propietario"
        | "capacidad-rechazada"
        | "ssrf-o-url-invalida"
        | "limite-pestanas"
        | "limite-ram"
        | "acceso-cookies-prohibido";
      readonly motivo: string;
      readonly traspaso?: ResultadoTraspasoHumano;
    };

export interface OpcionesGestorMotoresYPestanas {
  readonly motorCapacidades: MotorCapacidadesObjeto;
  readonly bandeja?: BandejaTeNecesita;
  readonly resolverDns?: ResolverDnsResearch;
  readonly ahora?: () => Date;
}

function normalizarSinTildes(txt: string): string {
  return String(txt ?? "")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH, "")
    .replace(RE_CONTROL, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function esObjetoPlanoSeguro(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.getOwnPropertySymbols(x).length > 0) return false;
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO.has(k)) return false;
  }
  return true;
}

function sha256Hex(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function decodificarEntidadesHtmlSeguro(texto: string): string {
  let out = String(texto ?? "");
  for (let paso = 0; paso < 2; paso++) {
    const prev = out;
    out = out
      .replace(/&#x([0-9a-fA-F]{1,6});/g, (_m, hex: string) => {
        const cp = Number.parseInt(hex, 16);
        return cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/&#(\d{1,7});/g, (_m, dec: string) => {
        const cp = Number.parseInt(dec, 10);
        return cp >= 0x20 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      })
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'");
    if (out === prev) break;
  }
  return out;
}

/**
 * Valida estrictamente que un endpoint CDP para `real-browser-cdp` apunte ÚNICAMENTE a loopback
 * local (`127.0.0.1` o `[::1]`) con puerto no privilegiado (`1024..65535`), sin credenciales,
 * sin `%` (percent-encoding traversal `%2e%2e`), sin `\\`, sin `..` y sin IPs octales/decimales.
 */
export function validarEndpointCdpLoopback(endpoint: string): { readonly valido: boolean; readonly normalizado?: string; readonly motivo?: string } {
  if (typeof endpoint !== "string" || endpoint.trim().length === 0 || endpoint.length > 256) {
    return { valido: false, motivo: "endpoint CDP vacío o demasiado largo" };
  }
  const raw = endpoint.trim();
  if (RE_CONTROL.test(raw) || RE_ZERO_WIDTH.test(raw) || /[%\\]/.test(raw) || raw.includes("..")) {
    return { valido: false, motivo: "endpoint CDP contiene percent-encoding, backslash, '..' o caracteres prohibidos" };
  }
  // Exigir sintaxis estricta de host literal `127.0.0.1` o `[::1]` (bloquea 0177.0.0.1, 2130706433, 127.1, etc.)
  if (!/^(?:http|ws):\/\/(?:127\.0\.0\.1|\[::1\]):(\d{4,5})(?:\/[A-Za-z0-9._/-]*)?$/i.test(raw)) {
    return { valido: false, motivo: "endpoint CDP debe usar estrictamente http(s)/ws sobre 127.0.0.1 o [::1] con puerto 1024..65535 y ruta limpia" };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { valido: false, motivo: "endpoint CDP no es una URL válida" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "ws:") {
    return { valido: false, motivo: `esquema CDP no permitido (solo http:/ws: loopback): ${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { valido: false, motivo: "endpoint CDP no puede incluir credenciales embebidas" };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "[::1]" && host !== "::1") {
    return { valido: false, motivo: `endpoint CDP debe ser loopback estricto 127.0.0.1 o [::1] (recibido: ${host})` };
  }
  if (parsed.search || parsed.hash || parsed.pathname.includes("..") || parsed.pathname.includes("%")) {
    return { valido: false, motivo: "endpoint CDP no puede contener query, fragmento ni traversal '..'" };
  }
  const puerto = parsed.port ? Number.parseInt(parsed.port, 10) : -1;
  if (!Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
    return { valido: false, motivo: `puerto CDP inválido (requiere 1024..65535): ${parsed.port || "ausente"}` };
  }
  return { valido: true, normalizado: `${parsed.protocol}//${host === "::1" ? "[::1]" : host}:${puerto}${parsed.pathname}` };
}

/**
 * Selecciona automáticamente el motor óptimo del Peldaño 2:
 * - `lightpanda-cdp` (Zig) / `servo-rust` (Rust) para investigación paralela, docs y extracción sin Chromium.
 * - `real-browser-cdp` (loopback `127.0.0.1`) SOLO para flujos interactivos aprobados explícitamente por el usuario.
 */
export function seleccionarMotorOptimo(solicitud: SolicitudSeleccionMotor): ResultadoSeleccionMotor {
  if (!esObjetoPlanoSeguro(solicitud)) {
    return { permitido: false, requiereAprobacionUsuario: false, motivo: "solicitud de motor inválida" };
  }
  if (!(TIPOS_TAREA_NAVEGADOR as readonly string[]).includes(solicitud.tipoTarea)) {
    return { permitido: false, requiereAprobacionUsuario: false, motivo: `tipoTarea desconocido: ${String(solicitud.tipoTarea)}` };
  }

  const disponibles = new Set<MotorNavegadorPeldano2>(
    solicitud.motoresDisponibles ?? ["lightpanda-cdp", "servo-rust", "real-browser-cdp"],
  );

  if (solicitud.tipoTarea === "flujo-interactivo-usuario") {
    if (solicitud.aprobacionUsuarioNavegadorReal !== true) {
      return {
        permitido: false,
        requiereAprobacionUsuario: true,
        motivo: "el flujo interactivo sobre real-browser-cdp exige aprobación explícita del usuario",
      };
    }
    if (!disponibles.has("real-browser-cdp")) {
      return {
        permitido: false,
        requiereAprobacionUsuario: false,
        motivo: "real-browser-cdp no está disponible en este entorno",
      };
    }
    const ep = validarEndpointCdpLoopback(solicitud.endpointCdpLoopback ?? "http://127.0.0.1:9222");
    if (!ep.valido || !ep.normalizado) {
      return {
        permitido: false,
        requiereAprobacionUsuario: false,
        motivo: ep.motivo ?? "endpoint CDP loopback inválido",
      };
    }
    return {
      permitido: true,
      motor: "real-browser-cdp",
      perfil: PERFILES_MOTOR_NAVEGADOR["real-browser-cdp"],
      endpointCdp: ep.normalizado,
      motivo: "flujo interactivo aprobado por el usuario sobre navegador real en loopback 127.0.0.1",
    };
  }

  // Tareas de investigación, lectura o render paralelo -> priorizar motores ultraligeros sin Chromium
  const preferencia: readonly MotorNavegadorPeldano2[] =
    solicitud.tipoTarea === "render-dom-paralelo" || solicitud.tipoTarea === "verificacion-layout"
      ? ["servo-rust", "lightpanda-cdp"]
      : ["lightpanda-cdp", "servo-rust"];

  for (const m of preferencia) {
    if (disponibles.has(m)) {
      return {
        permitido: true,
        motor: m,
        perfil: PERFILES_MOTOR_NAVEGADOR[m],
        motivo: `motor ultraligero ${m} (~${PERFILES_MOTOR_NAVEGADOR[m].ramBaseEstimadaMB} MB RAM) seleccionado para ${solicitud.tipoTarea}`,
      };
    }
  }

  return {
    permitido: false,
    requiereAprobacionUsuario: true,
    motivo: "no hay motor headless ligero (lightpanda-cdp/servo-rust) disponible; usar real-browser-cdp exige aprobación explícita",
  };
}

/**
 * Inspecciona URL, título, fragmento DOM/AXTree y acción para detectar login, passkey/WebAuthn,
 * 2FA/MFA, CAPTCHA o pantalla de pago (normalizando NFKC, zero-width y tildes).
 */
export function detectarNecesidadTraspasoHumano(contexto: ContextoPaginaInspeccion): ResultadoDeteccionTraspaso {
  if (!esObjetoPlanoSeguro(contexto)) {
    return { requiereTraspaso: true, motivo: "login", evidencia: "contexto de página inválido (fail-closed)" };
  }
  const decUrl = (s: string): string => {
    let cur = s;
    for (let i = 0; i < 2 && cur.includes("%"); i++) {
      try {
        const next = decodeURIComponent(cur);
        if (next === cur) break;
        cur = next;
      } catch {
        break;
      }
    }
    return cur;
  };
  const textos = [
    contexto.url,
    decUrl(contexto.url),
    contexto.titulo ?? "",
    contexto.htmlOFragmento ?? "",
    ...(contexto.etiquetasAccesibles ?? []),
    contexto.accionSolicitada ?? "",
  ]
    .filter((s) => typeof s === "string" && s.length > 0)
    .map((s) => normalizarSinTildes(decodificarEntidadesHtmlSeguro(s)));

  const combinado = textos.join("\n");
  for (const regla of REGLAS_TRASPASO_HUMANO) {
    const m = regla.re.exec(combinado);
    if (m) {
      return {
        requiereTraspaso: true,
        motivo: regla.motivo,
        evidencia: redactarSecretosEcosistema(m[0]!).slice(0, 80),
      };
    }
  }
  return { requiereTraspaso: false };
}

interface GrupoInterno {
  readonly grupoId: string;
  readonly agenteId: string;
  readonly motor: MotorNavegadorPeldano2;
  readonly capacidadRed: CapacidadObjeto;
  readonly maxPestanas: number;
  readonly presupuestoRamMB: number;
  estado: "activo" | "en-traspaso-humano" | "cerrado";
  readonly pestanas: Map<string, PestanaAislada>;
  ultimaTarjetaTraspasoId?: string;
  motivoTraspasoActual?: MotivoTraspasoHumano;
  readonly creadoEn: string;
}

/**
 * Orquestador Peldaño 2: gestiona grupos de pestañas aislados por agente con capacidades Ed25519
 * (`MotorCapacidades`), defensa anti-SSRF en cada salto y traspaso humano automático en `BandejaTeNecesita`.
 */
export class GestorMotoresYPestanas {
  private readonly motorCapacidades: MotorCapacidadesObjeto;
  private readonly bandeja: BandejaTeNecesita | undefined;
  private readonly resolverDns: ResolverDnsResearch | undefined;
  private readonly ahora: () => Date;
  private readonly grupos = new Map<string, GrupoInterno>();

  constructor(opciones: OpcionesGestorMotoresYPestanas) {
    if (!opciones || !(opciones.motorCapacidades instanceof MotorCapacidadesObjeto)) {
      throw new Error("GestorMotoresYPestanas requiere una instancia real de MotorCapacidadesObjeto");
    }
    this.motorCapacidades = opciones.motorCapacidades;
    this.bandeja = opciones.bandeja;
    this.resolverDns = opciones.resolverDns;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  /** Crea un grupo aislado de pestañas vinculado estrictamente a un `CapacidadObjeto` (`http-dominio`) válido. */
  crearGrupoPestanas(entrada: {
    readonly grupoId?: string;
    readonly agenteId: string;
    readonly motor: MotorNavegadorPeldano2;
    readonly capacidadRed: CapacidadObjeto;
    readonly aprobacionUsuarioNavegadorReal?: boolean;
    readonly endpointCdpLoopback?: string;
    readonly maxPestanas?: number;
    readonly presupuestoRamMB?: number;
  }): { readonly ok: true; readonly grupo: GrupoPestanasAgente } | { readonly ok: false; readonly motivo: string } {
    if (!esObjetoPlanoSeguro(entrada)) {
      return { ok: false, motivo: "entrada inválida para crear grupo de pestañas" };
    }
    if (typeof entrada.agenteId !== "string" || !RE_ID_SEGURO.test(entrada.agenteId)) {
      return { ok: false, motivo: "agenteId inválido" };
    }
    if (!(MOTORES_NAVEGADOR_PELDANO2 as readonly string[]).includes(entrada.motor)) {
      return { ok: false, motivo: `motor no soportado: ${String(entrada.motor)}` };
    }
    if (entrada.motor === "real-browser-cdp") {
      if (entrada.aprobacionUsuarioNavegadorReal !== true) {
        return { ok: false, motivo: "real-browser-cdp exige aprobacionUsuarioNavegadorReal === true" };
      }
      const ep = validarEndpointCdpLoopback(entrada.endpointCdpLoopback ?? "http://127.0.0.1:9222");
      if (!ep.valido) {
        return { ok: false, motivo: ep.motivo ?? "endpoint CDP loopback inválido" };
      }
    }

    // Verificar capacidad Ed25519 `http-dominio` y correspondencia exacta de titular (anti confused-deputy!)
    const verif = this.motorCapacidades.verificarCapacidad(entrada.capacidadRed);
    if (!verif.valida) {
      return { ok: false, motivo: `capacidad de red rechazada: ${verif.motivo ?? "inválida"}` };
    }
    if (entrada.capacidadRed.titular !== entrada.agenteId) {
      return {
        ok: false,
        motivo: `capacidad pertenece al titular «${entrada.capacidadRed.titular}», no a «${entrada.agenteId}» (confused deputy bloqueado)`,
      };
    }
    if (entrada.capacidadRed.recurso.tipo !== "http-dominio") {
      return {
        ok: false,
        motivo: `el grupo requiere capacidad de tipo "http-dominio" (recibido: ${entrada.capacidadRed.recurso.tipo})`,
      };
    }

    const grupoId = entrada.grupoId ? entrada.grupoId.trim() : `grp-${randomBytes(6).toString("hex")}`;
    if (!RE_ID_SEGURO.test(grupoId) || this.grupos.has(grupoId)) {
      return { ok: false, motivo: `grupoId inválido o duplicado: ${grupoId}` };
    }

    const maxPestanas = entrada.maxPestanas ?? MAX_PESTANAS_POR_GRUPO_DEFECTO;
    if (!Number.isSafeInteger(maxPestanas) || maxPestanas < 1 || maxPestanas > MAX_PESTANAS_POR_GRUPO_TECHO) {
      return { ok: false, motivo: `maxPestanas debe ser entero en 1..${MAX_PESTANAS_POR_GRUPO_TECHO}` };
    }
    const perfil = PERFILES_MOTOR_NAVEGADOR[entrada.motor];
    const presRam = entrada.presupuestoRamMB ?? (entrada.motor === "real-browser-cdp" ? 512 : 256);
    if (!Number.isSafeInteger(presRam) || presRam < perfil.ramBaseEstimadaMB + perfil.ramPorPestanaMB || presRam > MAX_RAM_MB_POR_GRUPO_TECHO) {
      return {
        ok: false,
        motivo: `presupuestoRamMB debe cubrir al menos 1 pestaña y no superar ${MAX_RAM_MB_POR_GRUPO_TECHO} MB`,
      };
    }

    const interno: GrupoInterno = {
      grupoId,
      agenteId: entrada.agenteId,
      motor: entrada.motor,
      capacidadRed: structuredClone(entrada.capacidadRed),
      maxPestanas,
      presupuestoRamMB: presRam,
      estado: "activo",
      pestanas: new Map(),
      creadoEn: this.ahora().toISOString(),
    };
    this.grupos.set(grupoId, interno);
    return { ok: true, grupo: this.proyectarGrupo(interno) };
  }

  /**
   * Abre o navega una pestaña dentro de un grupo aislado aplicando:
   * 1) Propiedad estricta del agente, 2) Prohibición de cookies/storage, 3) Bloqueo si el grupo está en traspaso humano,
   * 4) Anti-SSRF + autorización Ed25519 de `CapacidadObjeto` (`http-dominio`), 5) Topes de pestañas/RAM,
   * y 6) Detección automática de login/passkey/2FA/CAPTCHA/pago -> `traspasarAHumano`.
   */
  async navegarEnGrupo(entrada: {
    readonly grupoId: string;
    readonly agenteId: string;
    readonly pestanaId?: string;
    readonly url: string;
    readonly titulo?: string;
    readonly htmlOFragmento?: string;
    readonly etiquetasAccesibles?: readonly string[];
    readonly accionSolicitada?: string;
  }): Promise<ResultadoNavegacionPestana> {
    if (!esObjetoPlanoSeguro(entrada)) {
      return { ok: false, bloqueadoPor: "grupo-invalido", motivo: "entrada de navegación inválida" };
    }
    const grupo = this.grupos.get(entrada.grupoId);
    if (!grupo || grupo.estado === "cerrado") {
      return { ok: false, bloqueadoPor: "grupo-invalido", motivo: `grupo «${String(entrada.grupoId)}» no existe o está cerrado` };
    }
    if (grupo.agenteId !== entrada.agenteId) {
      return {
        ok: false,
        bloqueadoPor: "agente-no-propietario",
        motivo: `aislamiento violado: agente «${entrada.agenteId}» no puede operar el grupo de «${grupo.agenteId}»`,
      };
    }
    if (grupo.estado === "en-traspaso-humano") {
      return {
        ok: false,
        bloqueadoPor: "grupo-pausado-traspaso",
        motivo: `automatización detenida: el grupo «${grupo.grupoId}» está en traspaso humano (${grupo.motivoTraspasoActual ?? "pendiente"})`,
      };
    }
    if (
      (entrada.accionSolicitada && RE_ACCION_COOKIES_O_SECRETOS_PROHIBIDA.test(normalizarSinTildes(entrada.accionSolicitada))) ||
      (entrada.htmlOFragmento && /\bdocument\.cookie\b/i.test(entrada.htmlOFragmento))
    ) {
      return {
        ok: false,
        bloqueadoPor: "acceso-cookies-prohibido",
        motivo: "prohibido leer cookies crudas, storage local o credenciales del navegador",
      };
    }

    // 1. Validación estricta de URL (anti-SSRF + esquema + puertos) y capacidad Ed25519
    if (typeof entrada.url !== "string" || entrada.url.trim().length === 0 || RE_CONTROL.test(entrada.url) || RE_ZERO_WIDTH.test(entrada.url)) {
      return { ok: false, bloqueadoPor: "ssrf-o-url-invalida", motivo: "URL vacía o con caracteres de control/invisibles" };
    }
    const urlTrim = entrada.url.trim();
    const ssrf = await validarUrlPublicaAntiSsrf(urlTrim, {
      puertosPermitidos: grupo.capacidadRed.recurso.tipo === "http-dominio" ? grupo.capacidadRed.recurso.puertos : [80, 443],
      ...(this.resolverDns ? { resolverDns: this.resolverDns } : {}),
    });
    if (!ssrf.permitida || !ssrf.hostname) {
      return {
        ok: false,
        bloqueadoPor: "ssrf-o-url-invalida",
        motivo: ssrf.motivo ?? "URL bloqueada por anti-SSRF",
      };
    }

    const authCap = await this.motorCapacidades.autorizarOperacion(grupo.capacidadRed, {
      tipo: "http-dominio",
      metodo: "GET",
      url: urlTrim,
    });
    if (!authCap.permitido) {
      return {
        ok: false,
        bloqueadoPor: "capacidad-rechazada",
        motivo: authCap.motivo,
      };
    }

    // 2. Comprobar topes de pestañas y RAM si es una pestaña nueva
    const pestanaId = entrada.pestanaId?.trim() || `tab-${randomBytes(5).toString("hex")}`;
    if (!RE_ID_SEGURO.test(pestanaId)) {
      return { ok: false, bloqueadoPor: "grupo-invalido", motivo: "pestanaId inválido" };
    }
    const esNueva = !grupo.pestanas.has(pestanaId);
    if (esNueva) {
      if (grupo.pestanas.size + 1 > grupo.maxPestanas) {
        return {
          ok: false,
          bloqueadoPor: "limite-pestanas",
          motivo: `límite de ${grupo.maxPestanas} pestañas alcanzado en grupo «${grupo.grupoId}»`,
        };
      }
      const ramSiguiente = this.calcularRamEstimada(grupo, grupo.pestanas.size + 1);
      if (ramSiguiente > grupo.presupuestoRamMB) {
        return {
          ok: false,
          bloqueadoPor: "limite-ram",
          motivo: `presupuesto de RAM (${grupo.presupuestoRamMB} MB) excedido (${ramSiguiente} MB estimados)`,
        };
      }
    }

    // 3. Detección automática de login / passkey / 2FA / CAPTCHA / pago -> TRASPASO HUMANO INMEDIATO!
    const det = detectarNecesidadTraspasoHumano({
      url: urlTrim,
      ...(entrada.titulo !== undefined ? { titulo: entrada.titulo } : {}),
      ...(entrada.htmlOFragmento !== undefined ? { htmlOFragmento: entrada.htmlOFragmento } : {}),
      ...(entrada.etiquetasAccesibles !== undefined ? { etiquetasAccesibles: entrada.etiquetasAccesibles } : {}),
      ...(entrada.accionSolicitada !== undefined ? { accionSolicitada: entrada.accionSolicitada } : {}),
    });
    if (det.requiereTraspaso && det.motivo) {
      const traspaso = this.traspasarAHumano({
        grupoId: grupo.grupoId,
        pestanaId,
        motivo: det.motivo,
        dominio: ssrf.hostname,
        ...(det.evidencia !== undefined ? { evidencia: det.evidencia } : {}),
      });
      return {
        ok: false,
        bloqueadoPor: "traspaso-humano-requerido",
        motivo: traspaso.instruccionHumana,
        traspaso,
      };
    }

    const ahoraIso = this.ahora().toISOString();
    const previa = grupo.pestanas.get(pestanaId);
    const pestana: PestanaAislada = {
      pestanaId,
      grupoId: grupo.grupoId,
      urlActual: urlTrim,
      dominioActual: ssrf.hostname.toLowerCase(),
      titulo: redactarSecretosEcosistema((entrada.titulo ?? ssrf.hostname).replace(RE_CONTROL, "")).trim().slice(0, 140),
      pausadaPorTraspaso: false,
      abiertaEn: previa?.abiertaEn ?? ahoraIso,
      actualizadaEn: ahoraIso,
    };
    grupo.pestanas.set(pestanaId, pestana);

    return {
      ok: true,
      pestana: { ...pestana },
      grupo: this.proyectarGrupo(grupo),
      capacidadId: grupo.capacidadRed.id,
    };
  }

  /**
   * Detiene inmediatamente la automatización sobre un grupo, marca la pestaña pausada
   * y emite una tarjeta clara en `BandejaTeNecesita` devolviendo el control al usuario.
   */
  traspasarAHumano(entrada: {
    readonly grupoId: string;
    readonly pestanaId?: string;
    readonly motivo: MotivoTraspasoHumano;
    readonly dominio: string;
    readonly evidencia?: string;
  }): ResultadoTraspasoHumano {
    if (!esObjetoPlanoSeguro(entrada)) {
      throw new Error("entrada inválida para traspaso humano");
    }
    const grupo = this.grupos.get(entrada.grupoId);
    if (!grupo) {
      throw new Error(`grupo inexistente para traspaso humano: ${entrada.grupoId}`);
    }
    if (grupo.estado === "cerrado") {
      throw new Error(`grupo «${grupo.grupoId}» está cerrado: prohibido reactivar o traspasar`);
    }
    if (!(MOTIVOS_TRASPASO_HUMANO as readonly string[]).includes(entrada.motivo)) {
      throw new Error(`motivo de traspaso inválido: ${String(entrada.motivo)}`);
    }

    grupo.estado = "en-traspaso-humano";
    grupo.motivoTraspasoActual = entrada.motivo;
    if (entrada.pestanaId) {
      const p = grupo.pestanas.get(entrada.pestanaId);
      if (p) {
        grupo.pestanas.set(entrada.pestanaId, {
          ...p,
          pausadaPorTraspaso: true,
          motivoTraspaso: entrada.motivo,
          actualizadaEn: this.ahora().toISOString(),
        });
      }
    }

    const dominioSeguro = redactarSecretosEcosistema(entrada.dominio.replace(RE_CONTROL, "")).trim().slice(0, 100);
    const etiquetasMotivo: Record<MotivoTraspasoHumano, string> = {
      login: "inicio de sesión",
      "passkey-webauthn": "autenticación con passkey / WebAuthn",
      "2fa-mfa": "verificación de segundo factor (2FA/MFA)",
      captcha: "verificación humana (CAPTCHA)",
      pago: "pantalla de pago o datos bancarios",
    };
    const descMotivo = etiquetasMotivo[entrada.motivo];
    const instruccionHumana = `Automatización detenida en ${dominioSeguro} por ${descMotivo}: continúa manualmente y confirma cuando quieras que Esme retome.`;

    let tarjeta: TarjetaBandeja | undefined;
    if (this.bandeja) {
      tarjeta = this.bandeja.crearTarjeta({
        estado: "te-necesita",
        titulo: `Control devuelto al humano (${descMotivo})`,
        porque: instruccionHumana,
        origen: { tipo: "sistema", referenciaId: grupo.grupoId },
        queToca: [dominioSeguro, grupo.grupoId, ...(entrada.pestanaId ? [entrada.pestanaId] : [])],
        riesgo: entrada.motivo === "pago" || entrada.motivo === "passkey-webauthn" ? "critico" : "alto",
        irreversible: true,
        prioridad: 95,
        ttlMs: TTL_TARJETA_TRASPASO_MS,
      });
      grupo.ultimaTarjetaTraspasoId = tarjeta.id;
    }

    const huellaEventoSha256 = sha256Hex(
      `${grupo.grupoId}\n${entrada.pestanaId ?? ""}\n${entrada.motivo}\n${dominioSeguro}\n${this.ahora().toISOString()}`,
    );

    return {
      traspasado: true,
      grupoId: grupo.grupoId,
      ...(entrada.pestanaId !== undefined ? { pestanaId: entrada.pestanaId } : {}),
      motivo: entrada.motivo,
      automatizacionDetenida: true,
      instruccionHumana,
      ...(tarjeta !== undefined ? { tarjetaBandeja: tarjeta } : {}),
      huellaEventoSha256,
    };
  }

  /**
   * Reanuda un grupo tras intervención humana explícita:
   * - Exige que el grupo esté exactamente en `"en-traspaso-humano"` (jamás resucita grupos cerrados).
   * - Si hay `BandejaTeNecesita` vinculada y tarjeta de traspaso emitida, exige que la tarjeta haya sido
   *   aprobada realmente (`estado === "hecho"` y `ultimaDecision.accion` de permiso con `idDecision` coincidente),
   *   rechazando fail-closed si sigue pendiente (`"te-necesita"`) o fue rechazada (`"parado"`).
   */
  reanudarTrasTraspasoHumano(entrada: {
    readonly grupoId: string;
    readonly agenteId?: string;
    readonly confirmacionHumana: boolean;
    readonly idDecisionHumana: string;
  }): { readonly ok: true; readonly grupo: GrupoPestanasAgente } | { readonly ok: false; readonly motivo: string } {
    if (!esObjetoPlanoSeguro(entrada) || entrada.confirmacionHumana !== true || typeof entrada.idDecisionHumana !== "string" || !RE_ID_SEGURO.test(entrada.idDecisionHumana)) {
      return { ok: false, motivo: "reanudar requiere confirmación humana explícita e idDecisionHumana válido" };
    }
    const grupo = this.grupos.get(entrada.grupoId);
    if (!grupo || grupo.estado === "cerrado") {
      return { ok: false, motivo: "grupo inexistente o cerrado (prohibido resucitar)" };
    }
    if (grupo.estado !== "en-traspaso-humano") {
      return { ok: false, motivo: `el grupo «${grupo.grupoId}» no está en estado en-traspaso-humano (actual: ${grupo.estado})` };
    }
    if (entrada.agenteId !== undefined && entrada.agenteId !== grupo.agenteId) {
      return { ok: false, motivo: `agente «${entrada.agenteId}» no es propietario del grupo «${grupo.grupoId}»` };
    }
    if (this.bandeja && grupo.ultimaTarjetaTraspasoId) {
      const tarjeta = this.bandeja.obtenerTarjeta(grupo.ultimaTarjetaTraspasoId);
      if (!tarjeta) {
        return { ok: false, motivo: "tarjeta de traspaso en BandejaTeNecesita no encontrada" };
      }
      if (tarjeta.estado !== "hecho") {
        return {
          ok: false,
          motivo: `la tarjeta «${tarjeta.id}» en BandejaTeNecesita no está aprobada (estado actual: ${tarjeta.estado})`,
        };
      }
      const acc = tarjeta.ultimaDecision?.accion;
      if (acc !== "permitir-una-vez" && acc !== "permitir-siempre") {
        return {
          ok: false,
          motivo: `la tarjeta «${tarjeta.id}» no cuenta con decisión de permiso aprobada (acción: ${String(acc)})`,
        };
      }
      if (tarjeta.ultimaDecision?.idDecision !== entrada.idDecisionHumana) {
        return {
          ok: false,
          motivo: `idDecisionHumana no coincide con la decisión aprobada en BandejaTeNecesita`,
        };
      }
    }
    grupo.estado = "activo";
    delete grupo.motivoTraspasoActual;
    delete grupo.ultimaTarjetaTraspasoId;
    for (const [pid, p] of grupo.pestanas.entries()) {
      if (p.pausadaPorTraspaso) {
        const { motivoTraspaso: _omit, ...resto } = p;
        grupo.pestanas.set(pid, { ...resto, pausadaPorTraspaso: false, actualizadaEn: this.ahora().toISOString() });
      }
    }
    return { ok: true, grupo: this.proyectarGrupo(grupo) };
  }

  cerrarGrupo(grupoId: string): boolean {
    const grupo = this.grupos.get(grupoId);
    if (!grupo) return false;
    grupo.estado = "cerrado";
    grupo.pestanas.clear();
    return true;
  }

  obtenerGrupo(grupoId: string): GrupoPestanasAgente | undefined {
    const g = this.grupos.get(grupoId);
    return g ? this.proyectarGrupo(g) : undefined;
  }

  private calcularRamEstimada(g: GrupoInterno, numPestanas: number): number {
    const perfil = PERFILES_MOTOR_NAVEGADOR[g.motor];
    return perfil.ramBaseEstimadaMB + numPestanas * perfil.ramPorPestanaMB;
  }

  private proyectarGrupo(g: GrupoInterno): GrupoPestanasAgente {
    const doms = g.capacidadRed.recurso.tipo === "http-dominio" ? [...g.capacidadRed.recurso.dominios] : [];
    return {
      grupoId: g.grupoId,
      agenteId: g.agenteId,
      motor: g.motor,
      capacidadId: g.capacidadRed.id,
      dominiosAutorizados: doms,
      maxPestanas: g.maxPestanas,
      presupuestoRamMB: g.presupuestoRamMB,
      ramEstimadaActualMB: this.calcularRamEstimada(g, g.pestanas.size),
      estado: g.estado,
      pestanas: [...g.pestanas.values()].map((p) => ({ ...p })),
      ...(g.ultimaTarjetaTraspasoId !== undefined ? { ultimaTarjetaTraspasoId: g.ultimaTarjetaTraspasoId } : {}),
      ...(g.motivoTraspasoActual !== undefined ? { motivoTraspasoActual: g.motivoTraspasoActual } : {}),
      creadoEn: g.creadoEn,
    };
  }
}

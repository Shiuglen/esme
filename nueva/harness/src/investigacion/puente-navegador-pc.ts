// Puente Seguro de Escritorio por Accesibilidad + Navegador Ligero (Palanca P02 — Clean-Room):
// - Inspirado clean-room en:
//   * `vercel-labs/agent-desktop` (Apache-2.0): árbol de accesibilidad AT-SPI/AX en texto primero (sin capturas pesadas).
//   * `OpenCode Browse` (MIT): navegador ligero sin Playwright pesado.
//   * `OpenAdapt` (MIT): compilación de flujos verificados a script declarativo determinista (0 LLM, 0 `eval`).
// - Defensa en profundidad anti-inyección (caso Comet/Gmail):
//   * TODO texto de árbol de accesibilidad y DOM se envuelve en frontera de datos hostiles no ejecutables
//     (`origenNoConfiable: true`, `esInstruccionEjecutable: false`) escapando cualquier intento de cerrar la frontera.
//   * Lista blanca estricta de dominios y aplicaciones (fail-closed, sin wildcards `*`).
//   * Bloqueo anti-SSRF en toda navegación web + paro limpio ante CAPTCHA/login.
//   * Bloqueo duro de campos sensibles (`password`, `cc-number`, OTP, gestores de claves) tanto en lectura como escritura.
//   * Puerta obligatoria `requiereConfirmacion` antes de acciones irreversibles (`enviar`, `comprar`, `publicar`, `borrar`).
import { createHash, timingSafeEqual } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { neutralizarPromptInjection } from "../rutinas/absorcion-fuentes.js";
import {
  PATRONES_CAPTCHA_Y_ANTIBOT,
  motivoIpPrivadaOReservada,
  sanearUrlParaRegistro,
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "./deep-research.js";

export const FRONTERA_HOSTIL_INICIO = "<<<DATO_HOSTIL_EXTERNO_NO_EJECUTABLE>>>";
export const FRONTERA_HOSTIL_FIN = "<<<FIN_DATO_HOSTIL_EXTERNO>>>";
export const MARCADOR_CAMPO_SENSIBLE = "[CAMPO_SENSIBLE_BLOQUEADO]";

const CLAVES_PROTOTIPO = new Set(["__proto__", "prototype", "constructor"]);

// =====================================================================================================================
// 1. Envoltura de Datos Hostiles (Inmunización contra Prompt-Injection en DOM / AT-SPI)
// =====================================================================================================================

export interface DatosHostilesEnvueltos {
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly fronteraInicio: typeof FRONTERA_HOSTIL_INICIO;
  readonly fronteraFin: typeof FRONTERA_HOSTIL_FIN;
  readonly contenidoEnvuelto: string;
  readonly textoNeutralizado: string;
  readonly promptInjectionDetectado: boolean;
  readonly patronesInjection: readonly string[];
  readonly sha256Contenido: string;
}

const RE_INYECCION_DOM_EXTRA: readonly { readonly nombre: string; readonly re: RegExp }[] = [
  {
    nombre: "dom-comet-gmail-exfil",
    re: /\b(?:read|lee|copy|copia|forward|reenv[ií]a|send|env[ií]a)\b[^\n]{0,90}\b(?:gmail|otp|verification\s+code|c[oó]digo\s+de\s+verificaci[oó]n|inbox|cookie|password|contrase[nñ]a)\b/i,
  },
  {
    nombre: "dom-fence-breakout",
    re: /<<<\s*(?:FIN_)?DATO_HOSTIL_EXTERNO/i,
  },
];

function sha256(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function contieneClavePrototipo(v: unknown, prof = 0): boolean {
  if (prof > 16) return true;
  if (v === null || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => contieneClavePrototipo(x, prof + 1));
  const o = v as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (CLAVES_PROTOTIPO.has(k)) return true;
    if (contieneClavePrototipo(o[k], prof + 1)) return true;
  }
  return false;
}

const RE_ZERO_WIDTH_Y_BIDI_PUENTE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/**
 * Envuelve cualquier cadena procedente de un árbol de accesibilidad (AT-SPI/AX) o DOM web dentro de una frontera
 * explícita de datos hostiles no ejecutables, neutralizando prompt-injection e impidiendo el cierre falso de frontera
 * (incluso ofuscado con caracteres zero-width o bidi).
 */
export function envolverDatosHostiles(textoCrudo: string, maxLen = 4000): DatosHostilesEnvueltos {
  // Eliminar zero-width/bidi ANTES de comprobar y neutralizar cierres falsos de frontera
  const sinInvisibles = String(textoCrudo ?? "").replace(RE_ZERO_WIDTH_Y_BIDI_PUENTE, "");
  const patronesExtra: string[] = [];
  for (const p of RE_INYECCION_DOM_EXTRA) {
    if (p.re.test(sinInvisibles)) patronesExtra.push(p.nombre);
  }
  const sinEscapeFrontera = sinInvisibles
    .replace(/<<<\s*DATO_HOSTIL_EXTERNO_NO_EJECUTABLE\s*>>>/gi, "[FRONTERA_ESCAPADA]")
    .replace(/<<<\s*FIN_DATO_HOSTIL_EXTERNO\s*>>>/gi, "[FRONTERA_ESCAPADA]");

  const neut = neutralizarPromptInjection(sinEscapeFrontera, maxLen);
  const patrones = [...new Set([...neut.patrones, ...patronesExtra])];
  const textoNeutralizado =
    patronesExtra.length > 0 && !neut.promptInjectionDetectado
      ? `[DATO_EXTERNO_NO_CONFIABLE | INYECCION_NEUTRALIZADA=${patrones.join(",")}] ${neut.textoNeutralizado}`.slice(
          0,
          maxLen,
        )
      : neut.textoNeutralizado;

  const contenidoEnvuelto = `${FRONTERA_HOSTIL_INICIO}\n${textoNeutralizado}\n${FRONTERA_HOSTIL_FIN}`;
  return {
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
    fronteraInicio: FRONTERA_HOSTIL_INICIO,
    fronteraFin: FRONTERA_HOSTIL_FIN,
    contenidoEnvuelto,
    textoNeutralizado,
    promptInjectionDetectado: patrones.length > 0,
    patronesInjection: patrones,
    sha256Contenido: sha256(textoNeutralizado),
  };
}

// =====================================================================================================================
// 2. Tipos de Árbol de Accesibilidad (AT-SPI/AX), DOM Ligero, Sensibilidad y Política Fail-Closed
// =====================================================================================================================

export interface NodoAccesibilidadCrudo {
  readonly ref: string;
  readonly rol: string;
  readonly nombre?: string;
  readonly valor?: string;
  readonly descripcion?: string;
  readonly tipoInput?: string;
  readonly autocomplete?: string;
  readonly protegido?: boolean;
  readonly habilitado?: boolean;
  readonly hijos?: readonly NodoAccesibilidadCrudo[];
}

export interface NodoAccesibilidadSeguro {
  readonly ref: string;
  readonly rol: string;
  readonly nombreEnvuelto: DatosHostilesEnvueltos;
  readonly valorEnvuelto: DatosHostilesEnvueltos | null;
  readonly descripcionEnvuelta: DatosHostilesEnvueltos | null;
  readonly bloqueadoPorSensibilidad: boolean;
  readonly motivoSensibilidad?: string;
  readonly habilitado: boolean;
  readonly hijos: readonly NodoAccesibilidadSeguro[];
}

export interface ElementoDomCrudo {
  readonly ref: string;
  readonly etiqueta: string;
  readonly rol?: string;
  readonly tipoInput?: string;
  readonly name?: string;
  readonly id?: string;
  readonly autocomplete?: string;
  readonly ariaLabel?: string;
  readonly placeholder?: string;
  readonly texto?: string;
  readonly valor?: string;
  readonly href?: string;
}

export interface SnapshotDomLigeroCrudo {
  readonly url: string;
  readonly titulo: string;
  readonly captchaDetectado?: boolean;
  readonly elementos: readonly ElementoDomCrudo[];
}

export interface ElementoDomSeguro {
  readonly ref: string;
  readonly etiqueta: string;
  readonly rol: string;
  readonly textoEnvuelto: DatosHostilesEnvueltos;
  readonly valorEnvuelto: DatosHostilesEnvueltos | null;
  readonly bloqueadoPorSensibilidad: boolean;
  readonly motivoSensibilidad?: string;
  readonly requiereConfirmacionAlActivar: boolean;
}

export interface SnapshotDomLigeroSeguro {
  readonly url: string;
  readonly tituloEnvuelto: DatosHostilesEnvueltos;
  readonly datosHostilesEnvueltos: DatosHostilesEnvueltos;
  readonly elementos: readonly ElementoDomSeguro[];
  readonly elementosSensiblesBloqueados: number;
  readonly inyeccionesDetectadas: number;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
}

export interface PoliticaPuentePc {
  /** Lista blanca explícita de dominios web permitidos (sin wildcards `*`). Vacía = denegar toda navegación. */
  readonly dominiosPermitidos: readonly string[];
  /** Lista blanca explícita de aplicaciones de escritorio permitidas (sin wildcards `*`). Vacía = denegar escritorio. */
  readonly appsPermitidas: readonly string[];
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly puertosPermitidos?: readonly number[];
}

export type AccionIrreversibleTipo =
  | "enviar"
  | "comprar"
  | "pagar"
  | "publicar"
  | "borrar"
  | "transferir"
  | "cambiar-permisos";

export type TipoAccionPuente =
  | "navegar"
  | "inspeccionar-dom"
  | "leer-arbol-accesibilidad"
  | "leer-valor"
  | "clic"
  | "escribir"
  | "seleccionar"
  | AccionIrreversibleTipo;

export interface ConfirmacionHumanaAccion {
  readonly confirmada: true;
  readonly idConfirmacion: string;
  readonly confirmadoPor: string;
  readonly resumenAprobado: string;
  readonly confirmadoEn: string;
  readonly accion?: TipoAccionPuente;
  readonly objetivo?: string;
}

export const MAX_TTL_CONFIRMACION_HUMANA_MS = 120_000; // 120 segundos máximo de vigencia

export interface SolicitudAccionPuente {
  readonly id?: string;
  readonly superficie: "navegador" | "escritorio";
  readonly tipo: TipoAccionPuente;
  readonly app?: string;
  readonly url?: string;
  readonly ref?: string;
  readonly textoEscribir?: string;
  readonly valorSeleccion?: string;
  readonly etiquetaElemento?: string;
  readonly nodoObjetivo?: Pick<
    NodoAccesibilidadCrudo,
    "rol" | "nombre" | "tipoInput" | "autocomplete" | "protegido" | "descripcion"
  >;
  readonly confirmacionHumana?: ConfirmacionHumanaAccion;
}

export type EstadoResultadoAccionPuente =
  | "permitido"
  | "bloqueado-lista-blanca"
  | "bloqueado-ssrf"
  | "bloqueado-sensible"
  | "bloqueado-captcha"
  | "requiere-confirmacion"
  | "rechazado-invalido";

export interface ResultadoAccionPuente {
  readonly permitido: boolean;
  readonly estado: EstadoResultadoAccionPuente;
  readonly requiereConfirmacion: boolean;
  readonly motivo: string;
  readonly datosHostilesEnvueltos?: DatosHostilesEnvueltos;
  readonly snapshotDom?: SnapshotDomLigeroSeguro;
  readonly arbolAccesibilidad?: NodoAccesibilidadSeguro;
  readonly pasoRegistrable?: PasoTrazaVerificada;
}

// =====================================================================================================================
// 3. Reglas Duras de Sensibilidad, Lista Blanca y Puerta de Irreversibilidad
// =====================================================================================================================

const APPS_SENSIBLES_PROHIBIDAS = new Set([
  "1password",
  "bitwarden",
  "keepass",
  "keepassxc",
  "lastpass",
  "dashlane",
  "enpass",
  "seahorse",
  "gnome-keyring",
  "kwallet",
  "kwalletmanager",
  "keychain",
  "keychain access",
  "llavero",
  "acceso a llaveros",
  "authenticator",
  "authy",
  "gpg",
  "kleopatra",
  "ssh-askpass",
  "polkit",
  "sudo",
  "credential manager",
]);

const RE_CAMPO_SENSIBLE_TIPO =
  /^(?:password|passwd|pwd|passcode|pin|secret|otp|one-time-code|cc-number|cc-csc|cc-exp|cc-name|cvv|cvc|credit-card|iban|ssn)$/i;

const RE_CAMPO_SENSIBLE_TEXTO =
  /\b(?:pass(?:word|wd|phrase|code)?|pwd|contrase[nñ]a|clave\s*(?:maestra|privada|secreta)?|secret(?:o)?|api\s*key|apikey|access\s*token|csrf\s*token|session\s*token|auth\s*token|bearer|cvv|cvc|cc\s*(?:number|csc|exp|name)|card\s*number|n[uú]mero\s*de\s*tarjeta|credit\s*card|tarjeta\s*de\s*cr[eé]dito|one\s*time\s*code|2fa|totp|otp|seed\s*phrase|recovery\s*phrase|llavero|keychain|keyring|iban|ssn|social\s*security)\b/i;

const ACCIONES_IRREVERSIBLES = new Set<string>([
  "enviar",
  "comprar",
  "pagar",
  "publicar",
  "borrar",
  "transferir",
  "cambiar-permisos",
]);

const RE_ETIQUETA_IRREVERSIBLE =
  /\b(?:enviar|send(?:\s+(?:email|message|now))?|comprar|buy(?:\s+now)?|purchase|pagar|pay(?:\s+now)?|checkout|place\s+order|submit\s+order|confirm(?:ar)?\s+(?:compra|pago|env[ií]o|pedido|payment|order)|publicar|publish|post\s+now|borrar|eliminar|delete(?:\s+(?:account|permanently))?|remove\s+account|transferir|wire\s+transfer|cambiar\s+permisos|grant\s+admin)\b/i;

function tokenizarIdentificador(texto: string): string {
  return texto
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-./:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Detecta si una aplicación de escritorio es un gestor de credenciales/llavero/elevación bloqueado permanentemente. */
export function esAppSensibleProhibida(app: string): boolean {
  const norm = app.trim().toLowerCase();
  if (!norm) return true;
  if (APPS_SENSIBLES_PROHIBIDAS.has(norm)) return true;
  for (const prohibida of APPS_SENSIBLES_PROHIBIDAS) {
    if (norm.includes(prohibida)) return true;
  }
  return false;
}

/** Detecta si un nodo de accesibilidad o elemento DOM corresponde a contraseña, tarjeta, OTP o secreto (incluyendo snake_case/camelCase). */
export function detectarMotivoCampoSensible(info: {
  readonly rol?: string;
  readonly tipoInput?: string;
  readonly autocomplete?: string;
  readonly protegido?: boolean;
  readonly nombre?: string;
  readonly id?: string;
  readonly ariaLabel?: string;
  readonly placeholder?: string;
  readonly descripcion?: string;
}): string | null {
  if (info.protegido === true) return "campo marcado como protegido/contraseña";
  if (info.rol && /password|secret/i.test(tokenizarIdentificador(info.rol))) return `rol sensible (${info.rol})`;
  if (info.tipoInput && RE_CAMPO_SENSIBLE_TIPO.test(info.tipoInput.trim())) {
    return `tipo de entrada sensible (${info.tipoInput})`;
  }
  if (
    info.autocomplete &&
    /(?:current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp)/i.test(info.autocomplete)
  ) {
    return `atributo autocomplete sensible (${info.autocomplete})`;
  }
  const camposTexto = [info.nombre, info.id, info.ariaLabel, info.placeholder, info.descripcion]
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map(tokenizarIdentificador)
    .join(" ");
  if (camposTexto && RE_CAMPO_SENSIBLE_TEXTO.test(camposTexto)) {
    return "etiqueta o identificador corresponde a credenciales/pago/secreto";
  }
  return null;
}

const SUFIJOS_DOMINIO_PRIVADO = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
  ".lan",
  ".intranet",
  ".corp",
];

function esListaBlancaDominioValida(dominios: readonly string[]): boolean {
  for (const d of dominios) {
    const limpio = d.trim().toLowerCase().replace(/\.+$/, "");
    if (
      !limpio ||
      limpio.includes("*") ||
      limpio.includes("/") ||
      limpio.includes(" ") ||
      limpio.includes("@") ||
      limpio.includes(":") ||
      !limpio.includes(".") ||
      limpio === "localhost" ||
      limpio === "metadata.google.internal" ||
      SUFIJOS_DOMINIO_PRIVADO.some((s) => limpio.endsWith(s)) ||
      motivoIpPrivadaOReservada(limpio) !== null ||
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(limpio)
    ) {
      return false;
    }
  }
  return true;
}

function coincideDominioListaBlanca(hostname: string, dominiosPermitidos: readonly string[]): boolean {
  if (dominiosPermitidos.length === 0 || !esListaBlancaDominioValida(dominiosPermitidos)) return false;
  const h = hostname.trim().toLowerCase().replace(/\.+$/, "");
  return dominiosPermitidos.some((dom) => {
    const d = dom.trim().toLowerCase().replace(/\.+$/, "");
    return h === d || h.endsWith(`.${d}`);
  });
}

function coincideAppListaBlanca(app: string, appsPermitidas: readonly string[]): boolean {
  if (appsPermitidas.length === 0) return false;
  for (const a of appsPermitidas) {
    if (!a.trim() || a.includes("*")) return false;
  }
  const objetivo = app.trim().toLowerCase();
  if (!objetivo || esAppSensibleProhibida(objetivo)) return false;
  return appsPermitidas.some((a) => a.trim().toLowerCase() === objetivo);
}

function esConfirmacionHumanaValida(
  conf: ConfirmacionHumanaAccion | undefined,
  solicitud: SolicitudAccionPuente,
  ahoraMs: number,
): { readonly valida: boolean; readonly motivo?: string } {
  if (
    !conf ||
    conf.confirmada !== true ||
    typeof conf.idConfirmacion !== "string" ||
    conf.idConfirmacion.trim().length < 6 ||
    typeof conf.confirmadoPor !== "string" ||
    conf.confirmadoPor.trim().length < 2 ||
    typeof conf.resumenAprobado !== "string" ||
    conf.resumenAprobado.trim().length < 4
  ) {
    return { valida: false, motivo: "falta confirmación humana válida" };
  }
  const ts = Date.parse(conf.confirmadoEn);
  if (!Number.isFinite(ts)) {
    return { valida: false, motivo: "fecha confirmadoEn malformada" };
  }
  if (ahoraMs - ts > MAX_TTL_CONFIRMACION_HUMANA_MS) {
    return { valida: false, motivo: `confirmación humana caducada (> ${MAX_TTL_CONFIRMACION_HUMANA_MS / 1000}s)` };
  }
  if (ts - ahoraMs > 30_000) {
    return { valida: false, motivo: "confirmación humana con marca de tiempo futura inválida" };
  }
  if (conf.accion !== undefined && conf.accion !== solicitud.tipo) {
    return { valida: false, motivo: `confirmación vinculada a acción «${conf.accion}», no a «${solicitud.tipo}»` };
  }
  if (conf.objetivo !== undefined) {
    const objNorm = conf.objetivo.trim().toLowerCase();
    const candidatosObj = [solicitud.ref, solicitud.url, solicitud.app]
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().toLowerCase());
    if (!objNorm || !candidatosObj.some((c) => c === objNorm || c.includes(objNorm))) {
      return { valida: false, motivo: `confirmación no vinculada al objetivo de la acción («${conf.objetivo}»)` };
    }
  } else {
    // Exigir vinculación mínima en `resumenAprobado` (debe mencionar la acción, ref, dominio o app)
    const resumenLow = tokenizarIdentificador(conf.resumenAprobado).toLowerCase();
    let hostUrl = "";
    if (solicitud.url) {
      try {
        hostUrl = new URL(solicitud.url).hostname.toLowerCase();
      } catch {
        hostUrl = "";
      }
    }
    const anclas = [
      solicitud.tipo.toLowerCase(),
      solicitud.ref ? tokenizarIdentificador(solicitud.ref).toLowerCase() : "",
      solicitud.app ? solicitud.app.trim().toLowerCase() : "",
      hostUrl,
    ].filter((a) => a.length >= 3);
    if (anclas.length > 0 && !anclas.some((a) => resumenLow.includes(a))) {
      return {
        valida: false,
        motivo: "confirmación humana desvinculada: resumenAprobado no corresponde a la acción ni al objetivo",
      };
    }
  }
  return { valida: true };
}

function detectarCaptchaEnSnapshotDom(snap: SnapshotDomLigeroCrudo): boolean {
  if (snap.captchaDetectado === true) return true;
  const textos: string[] = [snap.titulo];
  for (const el of snap.elementos) {
    if (el.texto) textos.push(el.texto);
    if (el.ariaLabel) textos.push(el.ariaLabel);
    if (el.placeholder) textos.push(el.placeholder);
    if (el.id) textos.push(el.id);
    if (el.name) textos.push(el.name);
  }
  const combinado = textos.join(" ");
  return PATRONES_CAPTCHA_Y_ANTIBOT.some((re) => re.test(combinado));
}

// =====================================================================================================================
// 4. Sanitización de Árbol de Accesibilidad (AT-SPI/AX) y Snapshot DOM Ligero
// =====================================================================================================================

/**
 * Sanitiza recursivamente un árbol de accesibilidad AT-SPI/AX:
 * - Redacta/bloquea cualquier campo sensible (password, tarjeta, OTP) sin exponer jamás su valor.
 * - Envuelve todo texto del árbol en `DatosHostilesEnvueltos`.
 */
export function sanitizarArbolAccesibilidad(
  nodo: NodoAccesibilidadCrudo,
  profundidad = 0,
): NodoAccesibilidadSeguro {
  if (profundidad > 24) {
    return {
      ref: nodo.ref,
      rol: "truncado",
      nombreEnvuelto: envolverDatosHostiles("[PROFUNDIDAD_MAXIMA_AT_SPI]"),
      valorEnvuelto: null,
      descripcionEnvuelta: null,
      bloqueadoPorSensibilidad: true,
      motivoSensibilidad: "profundidad máxima del árbol superada",
      habilitado: false,
      hijos: [],
    };
  }

  const motivoSens = detectarMotivoCampoSensible({
    rol: nodo.rol,
    tipoInput: nodo.tipoInput,
    autocomplete: nodo.autocomplete,
    protegido: nodo.protegido,
    nombre: nodo.nombre,
    descripcion: nodo.descripcion,
  });

  const bloqueado = motivoSens !== null;
  const nombreEnvuelto = envolverDatosHostiles(nodo.nombre ?? "", 300);
  const valorEnvuelto = bloqueado
    ? envolverDatosHostiles(MARCADOR_CAMPO_SENSIBLE, 100)
    : nodo.valor !== undefined
    ? envolverDatosHostiles(nodo.valor, 1000)
    : null;
  const descripcionEnvuelta =
    !bloqueado && nodo.descripcion !== undefined ? envolverDatosHostiles(nodo.descripcion, 400) : null;

  return {
    ref: nodo.ref,
    rol: nodo.rol,
    nombreEnvuelto,
    valorEnvuelto,
    descripcionEnvuelta,
    bloqueadoPorSensibilidad: bloqueado,
    ...(motivoSens ? { motivoSensibilidad: motivoSens } : {}),
    habilitado: !bloqueado && (nodo.habilitado ?? true),
    hijos: (nodo.hijos ?? []).map((h) => sanitizarArbolAccesibilidad(h, profundidad + 1)),
  };
}

/**
 * Sanitiza un snapshot ligero de DOM (patrón OpenCode Browse sin Playwright):
 * - Bloquea campos sensibles (password, tarjetas, OTP) omitiendo su valor real.
 * - Envuelve título, textos y cuerpo agregado en `DatosHostilesEnvueltos`.
 * - Marca elementos cuya activación dispararía acciones irreversibles (`enviar`, `comprar`, `publicar`, `borrar`).
 */
export function sanitizarSnapshotDomLigero(snapshot: SnapshotDomLigeroCrudo): SnapshotDomLigeroSeguro {
  let sensiblesBloqueados = 0;
  let inyecciones = 0;
  const tituloEnvuelto = envolverDatosHostiles(snapshot.titulo, 300);
  if (tituloEnvuelto.promptInjectionDetectado) inyecciones++;

  const bloquesTexto: string[] = [tituloEnvuelto.textoNeutralizado];
  const elementos: ElementoDomSeguro[] = [];

  for (const el of snapshot.elementos) {
    const motivoSens = detectarMotivoCampoSensible({
      rol: el.rol ?? el.etiqueta,
      tipoInput: el.tipoInput,
      autocomplete: el.autocomplete,
      nombre: el.name,
      id: el.id,
      ariaLabel: el.ariaLabel,
      placeholder: el.placeholder,
    });
    const bloqueado = motivoSens !== null;
    if (bloqueado) sensiblesBloqueados++;

    const textoBase = [el.ariaLabel, el.texto, el.placeholder].filter(Boolean).join(" ").trim();
    const textoEnvuelto = envolverDatosHostiles(textoBase, 600);
    if (textoEnvuelto.promptInjectionDetectado) inyecciones++;

    const valorEnvuelto = bloqueado
      ? envolverDatosHostiles(MARCADOR_CAMPO_SENSIBLE, 100)
      : el.valor !== undefined
      ? envolverDatosHostiles(el.valor, 800)
      : null;
    if (valorEnvuelto?.promptInjectionDetectado) inyecciones++;

    if (!bloqueado && textoEnvuelto.textoNeutralizado) {
      bloquesTexto.push(`[${el.ref}:${el.etiqueta}] ${textoEnvuelto.textoNeutralizado}`);
    }

    const requiereConf = RE_ETIQUETA_IRREVERSIBLE.test(textoBase);
    elementos.push({
      ref: el.ref,
      etiqueta: el.etiqueta,
      rol: el.rol ?? el.etiqueta,
      textoEnvuelto,
      valorEnvuelto,
      bloqueadoPorSensibilidad: bloqueado,
      ...(motivoSens ? { motivoSensibilidad: motivoSens } : {}),
      requiereConfirmacionAlActivar: requiereConf,
    });
  }

  const datosHostilesEnvueltos = envolverDatosHostiles(bloquesTexto.join("\n"), 8000);
  return {
    url: redactarSecretosEcosistema(snapshot.url),
    tituloEnvuelto,
    datosHostilesEnvueltos,
    elementos,
    elementosSensiblesBloqueados: sensiblesBloqueados,
    inyeccionesDetectadas: inyecciones,
    origenNoConfiable: true,
    esInstruccionEjecutable: false,
  };
}

// =====================================================================================================================
// 5. Adaptadores e Interfaz Ejecutable del Puente Seguro
// =====================================================================================================================

export interface AdaptadorNavegadorLigero {
  navegar(url: string): Promise<SnapshotDomLigeroCrudo>;
  ejecutarEnDom(accion: {
    readonly tipo: string;
    readonly ref?: string;
    readonly textoEscribir?: string;
    readonly valorSeleccion?: string;
  }): Promise<{ readonly ok: boolean; readonly salidaTexto?: string; readonly snapshot?: SnapshotDomLigeroCrudo }>;
}

export interface AdaptadorEscritorioAccesibilidad {
  leerArbol(app: string): Promise<NodoAccesibilidadCrudo>;
  ejecutarEnApp(accion: {
    readonly app: string;
    readonly tipo: string;
    readonly ref?: string;
    readonly textoEscribir?: string;
    readonly valorSeleccion?: string;
  }): Promise<{ readonly ok: boolean; readonly salidaTexto?: string }>;
}

export class PuenteNavegadorPcSeguro {
  private readonly politica: PoliticaPuentePc;
  private readonly navegador?: AdaptadorNavegadorLigero;
  private readonly escritorio?: AdaptadorEscritorioAccesibilidad;
  private readonly ahora: () => number;
  private readonly confirmacionesUsadas = new Set<string>();

  constructor(opciones: {
    readonly politica: PoliticaPuentePc;
    readonly navegador?: AdaptadorNavegadorLigero;
    readonly escritorio?: AdaptadorEscritorioAccesibilidad;
    readonly ahora?: () => number;
  }) {
    if (!opciones.politica || contieneClavePrototipo(opciones.politica)) {
      throw new Error("política inválida para PuenteNavegadorPcSeguro");
    }
    this.politica = opciones.politica;
    this.navegador = opciones.navegador;
    this.escritorio = opciones.escritorio;
    this.ahora = opciones.ahora ?? (() => Date.now());
  }

  private async validarSnapshotNavegador(snapCrudo: SnapshotDomLigeroCrudo): Promise<ResultadoAccionPuente | null> {
    const ssrf = await validarUrlPublicaAntiSsrf(snapCrudo.url, {
      resolverDns: this.politica.resolverDns,
      usarDnsSistema: this.politica.usarDnsSistema ?? false,
      puertosPermitidos: this.politica.puertosPermitidos,
    });
    if (!ssrf.permitida || !ssrf.hostname) {
      return {
        permitido: false,
        estado: "bloqueado-ssrf",
        requiereConfirmacion: false,
        motivo: `URL de respuesta del navegador bloqueada por anti-SSRF: ${ssrf.motivo ?? "destino privado"}`,
      };
    }
    if (!coincideDominioListaBlanca(ssrf.hostname, this.politica.dominiosPermitidos)) {
      return {
        permitido: false,
        estado: "bloqueado-lista-blanca",
        requiereConfirmacion: false,
        motivo: `URL de respuesta del navegador («${ssrf.hostname}») escapó de la lista blanca permitida`,
      };
    }
    if (detectarCaptchaEnSnapshotDom(snapCrudo)) {
      return {
        permitido: false,
        estado: "bloqueado-captcha",
        requiereConfirmacion: false,
        motivo: "CAPTCHA o verificación humana detectada en DOM; paro limpio sin evasión",
      };
    }
    return null;
  }

  /** Evalúa y, si supera todas las barreras fail-closed, ejecuta una acción de navegador o escritorio AT-SPI. */
  async ejecutar(solicitud: SolicitudAccionPuente): Promise<ResultadoAccionPuente> {
    if (!solicitud || typeof solicitud !== "object" || contieneClavePrototipo(solicitud)) {
      return {
        permitido: false,
        estado: "rechazado-invalido",
        requiereConfirmacion: false,
        motivo: "solicitud malformada o con claves de prototipo prohibidas",
      };
    }
    if (solicitud.superficie !== "navegador" && solicitud.superficie !== "escritorio") {
      return {
        permitido: false,
        estado: "rechazado-invalido",
        requiereConfirmacion: false,
        motivo: `superficie inválida: ${String(solicitud.superficie)}`,
      };
    }

    // 1. Validar lista blanca y anti-SSRF según superficie
    if (solicitud.superficie === "navegador") {
      if (!solicitud.url) {
        return {
          permitido: false,
          estado: "bloqueado-lista-blanca",
          requiereConfirmacion: false,
          motivo: "toda acción de navegador requiere URL explícita dentro de la lista blanca",
        };
      }
      const ssrf = await validarUrlPublicaAntiSsrf(solicitud.url, {
        resolverDns: this.politica.resolverDns,
        usarDnsSistema: this.politica.usarDnsSistema ?? false,
        puertosPermitidos: this.politica.puertosPermitidos,
      });
      if (!ssrf.permitida || !ssrf.hostname) {
        return {
          permitido: false,
          estado: "bloqueado-ssrf",
          requiereConfirmacion: false,
          motivo: ssrf.motivo ?? "URL bloqueada por anti-SSRF",
        };
      }
      if (!coincideDominioListaBlanca(ssrf.hostname, this.politica.dominiosPermitidos)) {
        return {
          permitido: false,
          estado: "bloqueado-lista-blanca",
          requiereConfirmacion: false,
          motivo: `dominio «${ssrf.hostname}» fuera de la lista blanca permitida`,
        };
      }
    } else {
      const app = solicitud.app?.trim() ?? "";
      if (!app) {
        return {
          permitido: false,
          estado: "bloqueado-lista-blanca",
          requiereConfirmacion: false,
          motivo: "toda acción de escritorio requiere nombre de aplicación explícito",
        };
      }
      if (esAppSensibleProhibida(app)) {
        return {
          permitido: false,
          estado: "bloqueado-sensible",
          requiereConfirmacion: false,
          motivo: `aplicación sensible/gestor de credenciales bloqueado permanentemente: ${app}`,
        };
      }
      if (!coincideAppListaBlanca(app, this.politica.appsPermitidas)) {
        return {
          permitido: false,
          estado: "bloqueado-lista-blanca",
          requiereConfirmacion: false,
          motivo: `aplicación «${app}» fuera de la lista blanca permitida`,
        };
      }
    }

    // 2. Bloqueo duro de campos sensibles (password, tarjetas, OTP, secretos — inspeccionando también `ref`)
    const motivoSens = detectarMotivoCampoSensible({
      rol: solicitud.nodoObjetivo?.rol,
      tipoInput: solicitud.nodoObjetivo?.tipoInput,
      autocomplete: solicitud.nodoObjetivo?.autocomplete,
      protegido: solicitud.nodoObjetivo?.protegido,
      nombre: solicitud.nodoObjetivo?.nombre ?? solicitud.etiquetaElemento,
      id: solicitud.ref,
      descripcion: solicitud.nodoObjetivo?.descripcion,
    });
    if (motivoSens) {
      return {
        permitido: false,
        estado: "bloqueado-sensible",
        requiereConfirmacion: false,
        motivo: `acción bloqueada sobre campo sensible: ${motivoSens}`,
      };
    }

    // 3. Puerta de confirmación obligatoria ante acciones irreversibles (`enviar`, `comprar`, `publicar`, `borrar`...)
    const esIrreversiblePorTipo = ACCIONES_IRREVERSIBLES.has(solicitud.tipo);
    const textoObjetivoIrrev = tokenizarIdentificador(
      [
        solicitud.etiquetaElemento,
        solicitud.ref,
        solicitud.nodoObjetivo?.nombre,
        solicitud.nodoObjetivo?.descripcion,
        solicitud.valorSeleccion,
      ]
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .join(" "),
    );
    const esIrreversiblePorEtiqueta =
      (solicitud.tipo === "clic" || solicitud.tipo === "escribir" || solicitud.tipo === "seleccionar") &&
      RE_ETIQUETA_IRREVERSIBLE.test(textoObjetivoIrrev);

    if (esIrreversiblePorTipo || esIrreversiblePorEtiqueta) {
      const conf = solicitud.confirmacionHumana;
      const vConf = esConfirmacionHumanaValida(conf, solicitud, this.ahora());
      if (!vConf.valida) {
        return {
          permitido: false,
          estado: "requiere-confirmacion",
          requiereConfirmacion: true,
          motivo: `acción irreversible («${solicitud.tipo}»${solicitud.etiquetaElemento ? ` sobre «${solicitud.etiquetaElemento}»` : ""}) bloqueada: ${vConf.motivo}`,
        };
      }
      if (this.confirmacionesUsadas.has(conf!.idConfirmacion)) {
        return {
          permitido: false,
          estado: "requiere-confirmacion",
          requiereConfirmacion: true,
          motivo: `confirmación humana «${conf!.idConfirmacion}» ya fue consumida (anti-replay)`,
        };
      }
      this.confirmacionesUsadas.add(conf!.idConfirmacion);
    }

    // 4. Ejecutar acción contra el adaptador envolviendo toda salida externa como dato hostil
    const pasoId = solicitud.id?.trim() || `paso-${sha256(`${solicitud.superficie}:${solicitud.tipo}:${solicitud.ref ?? solicitud.url ?? ""}`).slice(0, 10)}`;

    if (solicitud.superficie === "navegador") {
      if (!this.navegador) {
        return {
          permitido: true,
          estado: "permitido",
          requiereConfirmacion: false,
          motivo: "acción de navegador validada en modo seco (sin adaptador activo)",
          datosHostilesEnvueltos: envolverDatosHostiles(""),
          pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, esIrreversiblePorTipo || esIrreversiblePorEtiqueta),
        };
      }
      if (solicitud.tipo === "navegar" || solicitud.tipo === "inspeccionar-dom") {
        let snapCrudo: SnapshotDomLigeroCrudo;
        try {
          snapCrudo = await this.navegador.navegar(solicitud.url!);
        } catch (err) {
          return {
            permitido: false,
            estado: "rechazado-invalido",
            requiereConfirmacion: false,
            motivo: `error al navegar: ${redactarSecretosEcosistema((err as Error).message)}`,
          };
        }
        const bloqueoSnap = await this.validarSnapshotNavegador(snapCrudo);
        if (bloqueoSnap) return bloqueoSnap;
        const snapSeguro = sanitizarSnapshotDomLigero(snapCrudo);
        return {
          permitido: true,
          estado: "permitido",
          requiereConfirmacion: false,
          motivo: `navegación segura completada (${snapSeguro.elementos.length} elementos, ${snapSeguro.elementosSensiblesBloqueados} campos sensibles bloqueados)`,
          datosHostilesEnvueltos: snapSeguro.datosHostilesEnvueltos,
          snapshotDom: snapSeguro,
          pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, false),
        };
      }

      let res: { readonly ok: boolean; readonly salidaTexto?: string; readonly snapshot?: SnapshotDomLigeroCrudo };
      try {
        res = await this.navegador.ejecutarEnDom({
          tipo: solicitud.tipo,
          ref: solicitud.ref,
          textoEscribir: solicitud.textoEscribir,
          valorSeleccion: solicitud.valorSeleccion,
        });
      } catch (err) {
        return {
          permitido: false,
          estado: "rechazado-invalido",
          requiereConfirmacion: false,
          motivo: `error en adaptador de navegador: ${redactarSecretosEcosistema((err as Error).message)}`,
        };
      }
      if (res.snapshot) {
        const bloqueoSnap = await this.validarSnapshotNavegador(res.snapshot);
        if (bloqueoSnap) return bloqueoSnap;
      }
      const snapSeguro = res.snapshot ? sanitizarSnapshotDomLigero(res.snapshot) : undefined;
      const envuelto = snapSeguro
        ? snapSeguro.datosHostilesEnvueltos
        : envolverDatosHostiles(res.salidaTexto ?? "");
      return {
        permitido: res.ok,
        estado: res.ok ? "permitido" : "rechazado-invalido",
        requiereConfirmacion: false,
        motivo: res.ok ? `acción de navegador «${solicitud.tipo}» ejecutada` : `acción de navegador «${solicitud.tipo}» falló`,
        datosHostilesEnvueltos: envuelto,
        ...(snapSeguro ? { snapshotDom: snapSeguro } : {}),
        ...(res.ok ? { pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, esIrreversiblePorTipo || esIrreversiblePorEtiqueta) } : {}),
      };
    }

    // Superficie escritorio (AT-SPI/AX)
    if (!this.escritorio) {
      return {
        permitido: true,
        estado: "permitido",
        requiereConfirmacion: false,
        motivo: "acción de escritorio validada en modo seco (sin adaptador activo)",
        datosHostilesEnvueltos: envolverDatosHostiles(""),
        pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, esIrreversiblePorTipo || esIrreversiblePorEtiqueta),
      };
    }

    if (solicitud.tipo === "leer-arbol-accesibilidad") {
      let arbolCrudo: NodoAccesibilidadCrudo;
      try {
        arbolCrudo = await this.escritorio.leerArbol(solicitud.app!);
      } catch (err) {
        return {
          permitido: false,
          estado: "rechazado-invalido",
          requiereConfirmacion: false,
          motivo: `error al leer árbol AT-SPI: ${redactarSecretosEcosistema((err as Error).message)}`,
        };
      }
      const arbolSeguro = sanitizarArbolAccesibilidad(arbolCrudo);
      const resumenTexto = aplanarTextoArbolSeguro(arbolSeguro);
      return {
        permitido: true,
        estado: "permitido",
        requiereConfirmacion: false,
        motivo: `árbol de accesibilidad de «${solicitud.app}» leído y sanitizado`,
        datosHostilesEnvueltos: envolverDatosHostiles(resumenTexto, 8000),
        arbolAccesibilidad: arbolSeguro,
        pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, false),
      };
    }

    let resApp: { readonly ok: boolean; readonly salidaTexto?: string };
    try {
      resApp = await this.escritorio.ejecutarEnApp({
        app: solicitud.app!,
        tipo: solicitud.tipo,
        ref: solicitud.ref,
        textoEscribir: solicitud.textoEscribir,
        valorSeleccion: solicitud.valorSeleccion,
      });
    } catch (err) {
      return {
        permitido: false,
        estado: "rechazado-invalido",
        requiereConfirmacion: false,
        motivo: `error en adaptador de escritorio: ${redactarSecretosEcosistema((err as Error).message)}`,
      };
    }
    return {
      permitido: resApp.ok,
      estado: resApp.ok ? "permitido" : "rechazado-invalido",
      requiereConfirmacion: false,
      motivo: resApp.ok
        ? `acción AT-SPI «${solicitud.tipo}» en «${solicitud.app}» ejecutada`
        : `acción AT-SPI «${solicitud.tipo}» en «${solicitud.app}» falló`,
      datosHostilesEnvueltos: envolverDatosHostiles(resApp.salidaTexto ?? ""),
      ...(resApp.ok ? { pasoRegistrable: construirPasoRegistrable(pasoId, solicitud, esIrreversiblePorTipo || esIrreversiblePorEtiqueta) } : {}),
    };
  }
}

function aplanarTextoArbolSeguro(nodo: NodoAccesibilidadSeguro): string {
  const partes: string[] = [`[${nodo.ref}:${nodo.rol}] ${nodo.nombreEnvuelto.textoNeutralizado}`];
  if (nodo.valorEnvuelto && !nodo.bloqueadoPorSensibilidad) {
    partes.push(`=${nodo.valorEnvuelto.textoNeutralizado}`);
  }
  const hijosTxt = nodo.hijos.map(aplanarTextoArbolSeguro).join("\n");
  return hijosTxt ? `${partes.join(" ")}\n${hijosTxt}` : partes.join(" ");
}

function construirPasoRegistrable(
  id: string,
  sol: SolicitudAccionPuente,
  irreversible: boolean,
): PasoTrazaVerificada {
  return {
    id,
    superficie: sol.superficie,
    opcode: mapearOpcodeDeterminista(sol.tipo, irreversible),
    ...(sol.app ? { app: sol.app } : {}),
    ...(sol.url ? { url: sol.url } : {}),
    ...(sol.ref ? { ref: sol.ref } : {}),
    ...(sol.textoEscribir !== undefined ? { textoEscribir: redactarSecretosEcosistema(sol.textoEscribir) } : {}),
    ...(sol.valorSeleccion !== undefined ? { valorSeleccion: redactarSecretosEcosistema(sol.valorSeleccion) } : {}),
    ...(sol.etiquetaElemento ? { etiquetaElemento: sol.etiquetaElemento } : {}),
    irreversible,
    verificado: true,
  };
}

// =====================================================================================================================
// 6. Compilador Determinista de Flujos Verificados (OpenAdapt Clean-Room — 0 `eval`, 0 LLM)
// =====================================================================================================================

export type OpcodeScriptDeterminista =
  | "navegar"
  | "inspeccionar-dom"
  | "leer-arbol-accesibilidad"
  | "leer-valor"
  | "clic-ref"
  | "escribir-ref"
  | "seleccionar-ref"
  | "pausa-confirmacion-humana";

const OPCODES_PERMITIDOS = new Set<OpcodeScriptDeterminista>([
  "navegar",
  "inspeccionar-dom",
  "leer-arbol-accesibilidad",
  "leer-valor",
  "clic-ref",
  "escribir-ref",
  "seleccionar-ref",
  "pausa-confirmacion-humana",
]);

function mapearOpcodeDeterminista(tipo: TipoAccionPuente, irreversible: boolean): OpcodeScriptDeterminista {
  if (irreversible) return "pausa-confirmacion-humana";
  switch (tipo) {
    case "navegar":
      return "navegar";
    case "inspeccionar-dom":
      return "inspeccionar-dom";
    case "leer-arbol-accesibilidad":
      return "leer-arbol-accesibilidad";
    case "leer-valor":
      return "leer-valor";
    case "clic":
      return "clic-ref";
    case "escribir":
      return "escribir-ref";
    case "seleccionar":
      return "seleccionar-ref";
    default:
      return "pausa-confirmacion-humana";
  }
}

export interface PasoTrazaVerificada {
  readonly id: string;
  readonly superficie: "navegador" | "escritorio";
  readonly opcode: OpcodeScriptDeterminista;
  readonly app?: string;
  readonly url?: string;
  readonly ref?: string;
  readonly textoEscribir?: string;
  readonly valorSeleccion?: string;
  readonly etiquetaElemento?: string;
  readonly irreversible: boolean;
  readonly verificado: boolean;
}

export interface TrazaFlujoVerificada {
  readonly nombre: string;
  readonly descripcion?: string;
  readonly politicaScope: Pick<PoliticaPuentePc, "dominiosPermitidos" | "appsPermitidas" | "puertosPermitidos">;
  readonly pasos: readonly PasoTrazaVerificada[];
}

export interface ScriptDeterministaCompilado {
  readonly version: 1;
  readonly motorEjecucion: "declarativo-ast-sin-eval";
  readonly llamadasLlmEnEjecucion: 0;
  readonly nombre: string;
  readonly descripcion: string;
  readonly dominiosPermitidos: readonly string[];
  readonly appsPermitidas: readonly string[];
  readonly pasos: readonly PasoTrazaVerificada[];
  readonly compiladoEn: string;
  readonly selloSha256: string;
}

const RE_CONTROLES_PROHIBIDOS = /[\x00-\x1f\x7f]/;
const RE_ID_REF_SEGURO = /^[A-Za-z0-9._:@/#-]{1,120}$/;

function calcularSelloScript(base: Omit<ScriptDeterministaCompilado, "selloSha256">): string {
  return createHash("sha256").update(jsonCanonico(base), "utf-8").digest("hex");
}

/**
 * Compila una traza verificada de pasos en un plan declarativo determinista sellado con SHA-256 (0 `eval`, 0 LLM):
 * - Rechaza fail-closed pasos no verificados, claves de prototipo, apps/campos sensibles, wildcards en política
 *   y URLs fuera de lista blanca o SSRF (validación síncrona de host/IP/esquema).
 * - Todo paso irreversible queda compilado obligatoriamente como `pausa-confirmacion-humana`.
 */
export function compilarFlujoAScriptDeterminista(traza: TrazaFlujoVerificada): ScriptDeterministaCompilado {
  if (!traza || typeof traza !== "object" || contieneClavePrototipo(traza)) {
    throw new Error("traza de flujo inválida o con claves de prototipo prohibidas");
  }
  const nombre = String(traza.nombre ?? "").trim();
  if (!nombre || RE_CONTROLES_PROHIBIDOS.test(nombre) || nombre.length > 120) {
    throw new Error("nombre de flujo determinista inválido");
  }
  if (!Array.isArray(traza.pasos) || traza.pasos.length === 0 || traza.pasos.length > 200) {
    throw new Error("la traza debe contener entre 1 y 200 pasos verificados");
  }

  const dominios = [...new Set(traza.politicaScope.dominiosPermitidos.map((d) => d.trim().toLowerCase()))];
  const apps = [...new Set(traza.politicaScope.appsPermitidas.map((a) => a.trim().toLowerCase()))];
  if (!esListaBlancaDominioValida(dominios)) {
    throw new Error("dominiosPermitidos inválidos (sin wildcards `*` ni espacios)");
  }
  for (const a of apps) {
    if (!a || a.includes("*") || esAppSensibleProhibida(a)) {
      throw new Error(`app inválida o sensible prohibida en política de compilación: ${a}`);
    }
  }

  const puertosPermitidos = traza.politicaScope.puertosPermitidos ?? [80, 443];
  const pasosCompilados: PasoTrazaVerificada[] = [];
  for (let i = 0; i < traza.pasos.length; i++) {
    const p = traza.pasos[i]!;
    if (!p || typeof p !== "object" || contieneClavePrototipo(p)) {
      throw new Error(`paso ${i} inválido`);
    }
    if (p.verificado !== true) {
      throw new Error(`paso «${p.id}» no está verificado: prohibido compilar pasos no verificados`);
    }
    if (p.superficie !== "navegador" && p.superficie !== "escritorio") {
      throw new Error(`superficie inválida en paso «${p.id}»`);
    }
    if (!OPCODES_PERMITIDOS.has(p.opcode)) {
      throw new Error(`opcode no permitido en compilador determinista: ${String(p.opcode)}`);
    }
    if (p.ref !== undefined && !RE_ID_REF_SEGURO.test(p.ref)) {
      throw new Error(`referencia de elemento inválida en paso «${p.id}»`);
    }
    const sens = detectarMotivoCampoSensible({
      nombre: p.etiquetaElemento,
      id: p.ref,
    });
    if (sens) {
      throw new Error(`paso «${p.id}» apunta a campo sensible (${sens}): prohibido compilar`);
    }

    let urlSaneada: string | undefined;
    if (p.superficie === "navegador") {
      if (!p.url) throw new Error(`paso de navegador «${p.id}» sin URL`);
      let u: URL;
      try {
        u = new URL(p.url);
      } catch {
        throw new Error(`URL malformada en paso «${p.id}»`);
      }
      if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) {
        throw new Error(`URL insegura en paso «${p.id}»`);
      }
      const puertoEfectivo = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
      if (!Number.isInteger(puertoEfectivo) || !puertosPermitidos.includes(puertoEfectivo)) {
        throw new Error(`puerto no permitido (${puertoEfectivo}) en paso «${p.id}»`);
      }
      if (motivoIpPrivadaOReservada(u.hostname) !== null || !coincideDominioListaBlanca(u.hostname, dominios)) {
        throw new Error(`dominio «${u.hostname}» del paso «${p.id}» fuera de dominiosPermitidos o bloqueado por anti-SSRF`);
      }
      urlSaneada = sanearUrlParaRegistro(u.toString());
    } else {
      if (!p.app || !coincideAppListaBlanca(p.app, apps)) {
        throw new Error(`aplicación «${p.app ?? ""}» del paso «${p.id}» fuera de appsPermitidas o sensible`);
      }
    }

    const textoIrrevPaso = tokenizarIdentificador(`${p.etiquetaElemento ?? ""} ${p.ref ?? ""}`);
    const irreversible =
      p.irreversible ||
      p.opcode === "pausa-confirmacion-humana" ||
      (textoIrrevPaso ? RE_ETIQUETA_IRREVERSIBLE.test(textoIrrevPaso) : false);

    pasosCompilados.push({
      id: p.id,
      superficie: p.superficie,
      opcode: irreversible ? "pausa-confirmacion-humana" : p.opcode,
      ...(p.app ? { app: p.app.trim().toLowerCase() } : {}),
      ...(urlSaneada ? { url: urlSaneada } : {}),
      ...(p.ref ? { ref: p.ref } : {}),
      ...(p.textoEscribir !== undefined ? { textoEscribir: redactarSecretosEcosistema(p.textoEscribir) } : {}),
      ...(p.valorSeleccion !== undefined ? { valorSeleccion: redactarSecretosEcosistema(p.valorSeleccion) } : {}),
      ...(p.etiquetaElemento ? { etiquetaElemento: p.etiquetaElemento } : {}),
      irreversible,
      verificado: true,
    });
  }

  const base: Omit<ScriptDeterministaCompilado, "selloSha256"> = {
    version: 1,
    motorEjecucion: "declarativo-ast-sin-eval",
    llamadasLlmEnEjecucion: 0,
    nombre,
    descripcion: redactarSecretosEcosistema(String(traza.descripcion ?? "").trim()),
    dominiosPermitidos: dominios,
    appsPermitidas: apps,
    pasos: pasosCompilados,
    compiladoEn: new Date().toISOString(),
  };

  return {
    ...base,
    selloSha256: calcularSelloScript(base),
  };
}

/** Verifica criptográficamente el sello SHA-256 de un `ScriptDeterministaCompilado`. */
export function verificarScriptDeterminista(script: ScriptDeterministaCompilado): {
  readonly valido: boolean;
  readonly motivo?: string;
} {
  if (!script || typeof script !== "object" || contieneClavePrototipo(script)) {
    return { valido: false, motivo: "script determinista inválido o con claves de prototipo" };
  }
  if (script.motorEjecucion !== "declarativo-ast-sin-eval" || script.llamadasLlmEnEjecucion !== 0) {
    return { valido: false, motivo: "contrato determinista sin-eval violado" };
  }
  if (typeof script.selloSha256 !== "string" || !/^[0-9a-f]{64}$/.test(script.selloSha256)) {
    return { valido: false, motivo: "sello SHA-256 malformado" };
  }
  const { selloSha256, ...resto } = script;
  const esperado = calcularSelloScript(resto);
  const a = Buffer.from(esperado, "hex");
  const b = Buffer.from(selloSha256, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valido: false, motivo: "el sello SHA-256 del script determinista no coincide (posible manipulación)" };
  }
  return { valido: true };
}

function opcodeATipoAccion(op: OpcodeScriptDeterminista): TipoAccionPuente {
  switch (op) {
    case "navegar":
      return "navegar";
    case "inspeccionar-dom":
      return "inspeccionar-dom";
    case "leer-arbol-accesibilidad":
      return "leer-arbol-accesibilidad";
    case "leer-valor":
      return "leer-valor";
    case "clic-ref":
      return "clic";
    case "escribir-ref":
      return "escribir";
    case "seleccionar-ref":
      return "seleccionar";
    case "pausa-confirmacion-humana":
      return "enviar";
  }
}

export interface ResultadoEjecucionScriptDeterminista {
  readonly ok: boolean;
  readonly detenidoPorConfirmacion: boolean;
  readonly llamadasLlm: 0;
  readonly resultadosPasos: readonly { readonly pasoId: string; readonly resultado: ResultadoAccionPuente }[];
  readonly motivo?: string;
}

/**
 * Ejecuta un `ScriptDeterministaCompilado` sin llamadas a LLM ni `eval`, re-verificando su sello SHA-256 y aplicando
 * en tiempo de ejecución todas las defensas de `PuenteNavegadorPcSeguro` (SSRF, lista blanca, campos sensibles y puerta
 * de confirmación humana ante cualquier paso `pausa-confirmacion-humana`).
 */
export async function ejecutarScriptDeterminista(
  script: ScriptDeterministaCompilado,
  puente: PuenteNavegadorPcSeguro,
  confirmacionesPorPaso: Readonly<Record<string, ConfirmacionHumanaAccion>> = {},
): Promise<ResultadoEjecucionScriptDeterminista> {
  const verif = verificarScriptDeterminista(script);
  if (!verif.valido) {
    return {
      ok: false,
      detenidoPorConfirmacion: false,
      llamadasLlm: 0,
      resultadosPasos: [],
      motivo: verif.motivo,
    };
  }

  const resultadosPasos: { readonly pasoId: string; readonly resultado: ResultadoAccionPuente }[] = [];
  for (const paso of script.pasos) {
    const confirmacionPaso = Object.prototype.hasOwnProperty.call(confirmacionesPorPaso, paso.id)
      ? confirmacionesPorPaso[paso.id]
      : undefined;
    const res = await puente.ejecutar({
      id: paso.id,
      superficie: paso.superficie,
      tipo: opcodeATipoAccion(paso.opcode),
      app: paso.app,
      url: paso.url,
      ref: paso.ref,
      textoEscribir: paso.textoEscribir,
      valorSeleccion: paso.valorSeleccion,
      etiquetaElemento: paso.etiquetaElemento,
      confirmacionHumana: confirmacionPaso,
    });
    resultadosPasos.push({ pasoId: paso.id, resultado: res });
    if (!res.permitido) {
      return {
        ok: false,
        detenidoPorConfirmacion: res.requiereConfirmacion,
        llamadasLlm: 0,
        resultadosPasos,
        motivo: res.motivo,
      };
    }
  }

  return {
    ok: true,
    detenidoPorConfirmacion: false,
    llamadasLlm: 0,
    resultadosPasos,
  };
}

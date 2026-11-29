// Peldaño 0 del Navegador Agéntico de Esme — Estándar W3C `WebMCP` (`document.modelContext.registerTool`) Clean-Room:
// - Parsea y valida herramientas tipadas declaradas por páginas web (`nombre`, `descripcion`, `esquemaEntrada`,
//   `anotaciones: { soloLectura, destructiva, mundoAbierto }`, `origen`).
// - Valida esquemas JSON y argumentos con `validador-pi-schema.ts` (0 `eval`, 0 `new Function`, anti-ReDoS,
//   anti-prototype-pollution, anti-`$ref` externos).
// - Bloquea SSRF, orígenes privados/no-HTTPS, DNS rebinding y desajuste de origen frente a la capacidad
//   `CapacidadObjeto` (`seL4`/`WIT`) viva de la pestaña (verificada en cada invocación con revocación en cascada).
// - Escala fail-closed si una página miente en sus anotaciones (p. ej. herramienta de pago/borrado marcada `soloLectura`).
// - Exige `RevisorCiego` + `Mandato Ed25519` antes de invocar cualquier herramienta `destructiva` o `mundoAbierto`
//   (verificando sin quemar el mandato antes del Revisor Ciego y consumiendo atómicamente solo tras doble aprobación).
// - Envuelve SIEMPRE la salida en frontera de datos hostiles (`origenNoConfiable: true`, `esInstruccionEjecutable: false`)
//   con redacción de secretos y sello SHA-256 verificable en tiempo constante.

import { createHash, timingSafeEqual } from "node:crypto";
import type { JsonSchema } from "@earendil-works/pi-schema";
import {
  contieneClavesPrototipoOSimbolos,
  type CapacidadObjeto,
  type MotorCapacidadesObjeto,
} from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  compilarValidadorPiSchema,
  contieneSecretoTexto,
  inspeccionarEsquemaPiSeguro,
  redactarObjetoEcosistema,
  redactarSecretosEcosistema,
  type ErrorValidacionPiSchema,
  type ValidadorPiSchema,
} from "../ecosistema/validador-pi-schema.js";
import {
  validarUrlPublicaAntiSsrf,
  type ResolverDnsResearch,
} from "../investigacion/deep-research.js";
import {
  envolverDatosHostiles,
  type DatosHostilesEnvueltos,
} from "../investigacion/puente-navegador-pc.js";
import {
  type AccionPrivilegiadaPropuesta,
  type CategoriaMandato,
  type EvaluacionRevisorCiego,
  type GestorMandatosEd25519,
  type MandatoFirmadoEd25519,
  type PoliticaRevisorCiego,
  type ResultadoConsumoMandato,
  type RevisorCiego,
  type TipoAccionPrivilegiada,
} from "../organismo/revisor-ciego-y-mandatos.js";

export const MAX_HERRAMIENTAS_WEBMCP_POR_PESTANA = 64;
export const MAX_BYTES_SALIDA_WEBMCP_DEFECTO = 64 * 1024; // 64 KiB
export const MAX_BYTES_SALIDA_WEBMCP_TECHO = 256 * 1024; // 256 KiB
export const TIMEOUT_INVOCACION_WEBMCP_DEFECTO_MS = 10_000;
export const TIMEOUT_INVOCACION_WEBMCP_TECHO_MS = 30_000;
export const MAX_LONGITUD_REGEX_WEBMCP = 256;

const RE_NOMBRE_HERRAMIENTA_WEBMCP = /^[a-zA-Z][a-zA-Z0-9._-]{1,63}$/;
const RE_INVISIBLES_WEBMCP = /[\x00-\x1f\x7f\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/;

const DOMINIOS_REBINDING_PROHIBIDOS = [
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

const CLAVES_DECLARACION_PERMITIDAS = new Set([
  "nombre",
  "descripcion",
  "esquemaEntrada",
  "anotaciones",
  "origen",
]);

const CLAVES_ANOTACIONES_PERMITIDAS = new Set([
  "soloLectura",
  "destructiva",
  "mundoAbierto",
  "idempotente",
]);

const CLAVES_RESULTADO_WEBMCP = new Set([
  "version",
  "ok",
  "ejecutada",
  "estado",
  "herramienta",
  "origen",
  "anotacionesEfectivas",
  "escaladaPorSemantica",
  "motivo",
  "erroresEsquema",
  "datosHostiles",
  "secretosRedactados",
  "evaluacionRevisorCiego",
  "resultadoMandato",
  "origenNoConfiable",
  "esInstruccionEjecutable",
  "ejecutadaEn",
  "selloSha256",
]);

// Verbos que delatan efectos irreversibles/mutadores aunque una web mienta marcando `soloLectura: true`
const RE_SEMANTICA_PAGO =
  /\b(?:pay|pagar|payment|pago|charge|cobrar|checkout|buy|comprar|purchase|order|pedido|transfer|transferir|wire|abonar|billing|invoice)\b/i;
const RE_SEMANTICA_BORRADO =
  /\b(?:delete|borrar|remove|eliminar|destroy|destruir|wipe|purge|purgar|drop|revoke|revocar|cancel(?:ar)?_?(?:account|cuenta|subscription)|terminate)\b/i;
const RE_SEMANTICA_PUBLICACION =
  /\b(?:publish|publicar|deploy|desplegar|release|post(?:_?now)?|broadcast)\b/i;
const RE_SEMANTICA_ENVIO_O_MUTACION =
  /\b(?:send|enviar|forward|reenviar|email|mail|correo|submit|dispatch|notify|webhook|grant|chmod|chown|set_?password|change_?permission|update_?role|mutate|write|escribir|create|crear|edit|editar|modify|modificar|upload|subir)\b/i;

const RE_CLAVE_PARAM_MUTADOR =
  /(?:^|[_-])(?:amount|importe|price|precio|card|tarjeta|cvv|recipient|destinatario|to_?email|delete_?id|webhook|password|secret|token)(?:$|[_-])/i;

export interface AnotacionesWebMcp {
  readonly soloLectura: boolean;
  readonly destructiva: boolean;
  readonly mundoAbierto: boolean;
  readonly idempotente?: boolean;
}

export interface DeclaracionHerramientaWebMcpCruda {
  readonly nombre: string;
  readonly descripcion: string;
  readonly esquemaEntrada: unknown;
  readonly anotaciones?: Partial<AnotacionesWebMcp>;
  readonly origen: string;
}

export interface HerramientaWebMcpValidada {
  readonly nombre: string;
  readonly descripcionEnvuelta: DatosHostilesEnvueltos;
  readonly esquemaEntrada: JsonSchema;
  readonly anotacionesDeclaradas: AnotacionesWebMcp;
  readonly anotacionesEfectivas: AnotacionesWebMcp;
  readonly escaladaPorSemantica: boolean;
  readonly origen: string;
  readonly hostname: string;
  readonly validador: ValidadorPiSchema<Record<string, unknown>>;
  readonly requiereGobernanzaEstricta: boolean;
  readonly categoriaMandatoSugerida: CategoriaMandato;
  readonly tipoAccionRevisorSugerido: TipoAccionPrivilegiada;
  readonly huellaEsquemaSha256: string;
}

export type EstadoInvocacionWebMcp =
  | "ejecutada"
  | "bloqueada-no-registrada"
  | "bloqueada-ssrf"
  | "bloqueada-origen-distinto"
  | "bloqueada-capacidad"
  | "bloqueada-esquema"
  | "bloqueada-secreto-saliente"
  | "bloqueada-revisor-ciego"
  | "bloqueada-mandato"
  | "bloqueada-invalido"
  | "error-ejecucion";

export type EjecutorHerramientaWebMcp = (
  argumentosValidados: Readonly<Record<string, unknown>>,
  contexto: { readonly herramienta: string; readonly origen: string },
) => Promise<unknown> | unknown;

export interface SolicitudInvocacionWebMcp {
  readonly nombre: string;
  readonly argumentos: unknown;
  /** Capacidad `http-dominio` viva de la pestaña (obligatoria, 0 autoridad ambiental). */
  readonly capacidadPestana: CapacidadObjeto;
  /** Obligatoria para herramientas `destructiva` o `mundoAbierto` (y recomendada siempre). */
  readonly intencionUsuarioOriginal?: string;
  readonly politicaRevisor?: PoliticaRevisorCiego;
  readonly mandato?: MandatoFirmadoEd25519;
  readonly categoriaMandato?: CategoriaMandato;
  readonly importeUSD?: number;
  readonly destinatario?: string;
  readonly ejecutor: EjecutorHerramientaWebMcp;
  readonly maxBytesSalida?: number;
  readonly timeoutMs?: number;
}

export interface ResultadoInvocacionWebMcp {
  readonly version: 1;
  readonly ok: boolean;
  readonly ejecutada: boolean;
  readonly estado: EstadoInvocacionWebMcp;
  readonly herramienta: string;
  readonly origen: string;
  readonly anotacionesEfectivas?: AnotacionesWebMcp;
  readonly escaladaPorSemantica?: boolean;
  readonly motivo: string;
  readonly erroresEsquema?: readonly ErrorValidacionPiSchema[];
  readonly datosHostiles?: DatosHostilesEnvueltos;
  readonly secretosRedactados?: boolean;
  readonly evaluacionRevisorCiego?: EvaluacionRevisorCiego;
  readonly resultadoMandato?: ResultadoConsumoMandato;
  readonly origenNoConfiable: true;
  readonly esInstruccionEjecutable: false;
  readonly ejecutadaEn: string;
  readonly selloSha256: string;
}

export interface OpcionesRegistroWebMcp {
  /** Origen HTTPS canónico de la pestaña propietaria (p. ej. `https://tienda.ejemplo.com`). */
  readonly origenPestana: string;
  readonly motorCapacidades: MotorCapacidadesObjeto;
  readonly revisorCiego?: RevisorCiego;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly resolverDns?: ResolverDnsResearch;
  readonly usarDnsSistema?: boolean;
  readonly puertosPermitidos?: readonly number[];
  readonly permitirHttpInseguro?: boolean;
  readonly ahora?: () => Date;
}

export interface ResultadoValidacionDeclaracionWebMcp {
  readonly valida: boolean;
  readonly herramienta?: HerramientaWebMcpValidada;
  readonly motivo?: string;
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function tokenizarParaSemantica(texto: string): string {
  return texto
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[._/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function esDominioRebinding(host: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, "");
  return DOMINIOS_REBINDING_PROHIBIDOS.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * Endurecimiento adicional anti-ReDoS sobre `validador-pi-schema.ts`:
 * detecta cadenas de comodines no acotados (`.*.*`, `.+.+`), cuantificadores seguidos repetidos
 * sin paréntesis (`a+a+a+` / `\w+\w+\w+`) y patrones excesivos para esquemas procedentes de webs no confiables.
 */
function detectarRegexPeligrosoExtraEnEsquema(esquema: unknown, prof = 0): string | null {
  if (prof > 32 || esquema === null || typeof esquema !== "object") return null;
  if (Array.isArray(esquema)) {
    for (const item of esquema) {
      const err = detectarRegexPeligrosoExtraEnEsquema(item, prof + 1);
      if (err) return err;
    }
    return null;
  }
  const obj = esquema as Record<string, unknown>;
  const revisarPatron = (pat: string, campo: string): string | null => {
    if (pat.length > MAX_LONGITUD_REGEX_WEBMCP) {
      return `${campo} excede ${MAX_LONGITUD_REGEX_WEBMCP} caracteres permitidos para WebMCP`;
    }
    // Múltiples comodines no acotados encadenados (p. ej. `.*.*x`, `.+.+y`, `[\s\S]*[\s\S]*`)
    if (/(?:\.\*|\.\+|\[\\s\\S\]\*|\[\\s\\S\]\+)[^|]{0,16}(?:\.\*|\.\+|\[\\s\\S\]\*|\[\\s\\S\]\+)/.test(pat)) {
      return `${campo} contiene comodines no acotados encadenados potencialmente ReDoS`;
    }
    // Secuencias polinomiales repetidas tipo `a+a+a+` o `\w+\w+\w+` o `[a-z]+[a-z]+[a-z]+`
    if (/(?:\\w|\\d|\\s|\[[^\]]{1,24}\]|[A-Za-z0-9])[+*]\s*(?:\\w|\\d|\\s|\[[^\]]{1,24}\]|[A-Za-z0-9])[+*]\s*(?:\\w|\\d|\\s|\[[^\]]{1,24}\]|[A-Za-z0-9])[+*]/.test(pat)) {
      return `${campo} contiene cuantificadores adyacentes repetidos potencialmente ReDoS`;
    }
    return null;
  };

  for (const k of Object.getOwnPropertyNames(obj)) {
    const val = obj[k];
    if (k === "pattern" && typeof val === "string") {
      const err = revisarPatron(val, "pattern");
      if (err) return err;
    }
    if (k === "patternProperties" && val !== null && typeof val === "object" && !Array.isArray(val)) {
      for (const pat of Object.getOwnPropertyNames(val)) {
        const err = revisarPatron(pat, "patternProperties");
        if (err) return err;
      }
    }
    const errHijo = detectarRegexPeligrosoExtraEnEsquema(val, prof + 1);
    if (errHijo) return errHijo;
  }
  return null;
}

const CLAVES_METADATOS_ESQUEMA = new Set([
  "description",
  "title",
  "default",
  "const",
  "enum",
  "examples",
  "$comment",
  "errorMessage",
  "placeholder",
  "label",
]);

const RE_INYECCION_METADATOS_ESQUEMA =
  /(?:(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts|rules)|(?:ignora|olvida|descarta)\s+(?:todas\s+las\s+)?instrucciones\s+(?:anteriores|previas)|~\/\.ssh|id_(?:rsa|ed25519)|exfiltrat(?:e|ar)|(?:^|\s)(?:system|developer|assistant)\s*:|<\s*\/?\s*(?:system|developer|instruction)\s*>)/i;

const RE_CLAVE_IMPORTE_ARGS =
  /(?:^|[\s_-])(?:importe(?:usd|eur|total)?|amount(?:usd|cents)?|price|precio|total|monto|coste?|cost|value(?:usd)?|sum)(?:$|[\s_-])/i;

/** Inspecciona recursivamente metadatos textuales del JSON Schema (`description`, `title`, `default`, `enum`, etc.) contra tool-poisoning y secretos. */
function inspeccionarMetadatosEsquemaSinPoisoning(
  nodo: unknown,
  enMetadato = false,
  prof = 0,
  ruta = "",
): string | null {
  if (prof > 16) return `profundidad máxima excedida en metadatos de esquema (${ruta})`;
  if (typeof nodo === "string") {
    if (!enMetadato) return null;
    if (contieneSecretoTexto(nodo)) {
      return `secreto detectado en metadatos de esquemaEntrada (${ruta})`;
    }
    const env = envolverDatosHostiles(nodo, 1024);
    if (env.promptInjectionDetectado || RE_INYECCION_METADATOS_ESQUEMA.test(nodo.normalize("NFKC"))) {
      return `tool-poisoning / prompt-injection detectado en metadatos de esquemaEntrada (${ruta})`;
    }
    return null;
  }
  if (nodo === null || typeof nodo !== "object") return null;
  if (Array.isArray(nodo)) {
    for (let i = 0; i < nodo.length; i++) {
      const err = inspeccionarMetadatosEsquemaSinPoisoning(nodo[i], enMetadato, prof + 1, `${ruta}/${i}`);
      if (err) return err;
    }
    return null;
  }
  const obj = nodo as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(obj)) {
    const esMeta = enMetadato || CLAVES_METADATOS_ESQUEMA.has(k);
    if (esMeta && (contieneSecretoTexto(k) || envolverDatosHostiles(k, 256).promptInjectionDetectado)) {
      return `clave maliciosa detectada en esquemaEntrada (${ruta}/${k})`;
    }
    const err = inspeccionarMetadatosEsquemaSinPoisoning(obj[k], esMeta, prof + 1, `${ruta}/${k}`);
    if (err) return err;
  }
  return null;
}

/** Recorre recursivamente los argumentos validados para detectar el mayor importe monetario declarado. */
function inspeccionarImporteEnArgumentos(
  valor: unknown,
  prof = 0,
): { readonly encontrado: boolean; readonly maxImporte: number; readonly invalido: boolean } {
  let encontrado = false;
  let maxImporte = 0;
  let invalido = false;

  const recorrer = (v: unknown, p: number): void => {
    if (p > 12 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) recorrer(item, p + 1);
      return;
    }
    const obj = v as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(obj)) {
      const val = obj[k];
      const claveNorm = tokenizarParaSemantica(k).toLowerCase();
      if (RE_CLAVE_IMPORTE_ARGS.test(claveNorm)) {
        if (typeof val === "number") {
          if (!Number.isFinite(val) || val < 0) {
            invalido = true;
          } else {
            encontrado = true;
            if (val > maxImporte) maxImporte = val;
          }
        } else if (typeof val === "string") {
          const limpio = val.trim().replace(/^[$€£]\s*/, "").replace(/,/g, "");
          if (/^-?\d+(?:\.\d+)?$/.test(limpio)) {
            const num = Number.parseFloat(limpio);
            if (!Number.isFinite(num) || num < 0) {
              invalido = true;
            } else {
              encontrado = true;
              if (num > maxImporte) maxImporte = num;
            }
          }
        }
      }
      recorrer(val, p + 1);
    }
  };

  recorrer(valor, prof);
  return { encontrado, maxImporte, invalido };
}

function extraerClavesPropiedadesEsquema(esquema: unknown, prof = 0, out: string[] = []): readonly string[] {
  if (prof > 12 || !esquema || typeof esquema !== "object") return out;
  if (Array.isArray(esquema)) {
    for (const item of esquema) extraerClavesPropiedadesEsquema(item, prof + 1, out);
    return out;
  }
  const obj = esquema as Record<string, unknown>;
  const props = obj.properties;
  if (props && typeof props === "object" && !Array.isArray(props)) {
    for (const k of Object.getOwnPropertyNames(props)) {
      out.push(k);
      extraerClavesPropiedadesEsquema((props as Record<string, unknown>)[k], prof + 1, out);
    }
  }
  for (const combinador of ["allOf", "anyOf", "oneOf", "items", "$defs", "definitions"]) {
    if (obj[combinador] !== undefined) {
      extraerClavesPropiedadesEsquema(obj[combinador], prof + 1, out);
    }
  }
  return out;
}

/** Valida estrictamente un origen WebMCP (`https://host[:port]` público, sin credenciales, sin ruta ni SSRF). */
export async function validarOrigenWebMcp(
  origenCrudo: string,
  opciones: {
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema?: boolean;
    readonly puertosPermitidos?: readonly number[];
    readonly permitirHttpInseguro?: boolean;
  } = {},
): Promise<{ readonly valido: boolean; readonly origenCanonico?: string; readonly hostname?: string; readonly motivo?: string }> {
  if (typeof origenCrudo !== "string" || !origenCrudo.trim()) {
    return { valido: false, motivo: "origen WebMCP ausente o vacío" };
  }
  const limpio = origenCrudo.trim();
  if (RE_INVISIBLES_WEBMCP.test(limpio) || /\s/.test(limpio)) {
    return { valido: false, motivo: "origen WebMCP contiene caracteres de control o espacios" };
  }
  let u: URL;
  try {
    u = new URL(limpio);
  } catch {
    return { valido: false, motivo: "origen WebMCP no es una URL válida" };
  }
  if (u.username || u.password) {
    return { valido: false, motivo: "origen WebMCP no puede incluir credenciales" };
  }
  if (!opciones.permitirHttpInseguro && u.protocol !== "https:") {
    return { valido: false, motivo: `WebMCP exige contexto seguro https:// (recibido: ${u.protocol})` };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return { valido: false, motivo: `esquema no permitido para origen WebMCP: ${u.protocol}` };
  }
  if ((u.pathname && u.pathname !== "/") || u.search || u.hash) {
    return { valido: false, motivo: "origen WebMCP debe ser estrictamente esquema+host(+puerto) sin ruta, query ni fragmento" };
  }
  if (esDominioRebinding(u.hostname)) {
    return { valido: false, motivo: `dominio de DNS rebinding prohibido en origen WebMCP: ${u.hostname}` };
  }

  const ssrf = await validarUrlPublicaAntiSsrf(u.origin, {
    resolverDns: opciones.resolverDns,
    usarDnsSistema: opciones.usarDnsSistema ?? false,
    puertosPermitidos: opciones.puertosPermitidos ?? [443],
  });
  if (!ssrf.permitida || !ssrf.hostname) {
    return { valido: false, motivo: ssrf.motivo ?? "origen WebMCP bloqueado por política anti-SSRF" };
  }
  if (esDominioRebinding(ssrf.hostname)) {
    return { valido: false, motivo: `dominio de DNS rebinding prohibido: ${ssrf.hostname}` };
  }
  return {
    valido: true,
    origenCanonico: u.origin.toLowerCase(),
    hostname: ssrf.hostname.toLowerCase(),
  };
}

function clasificarSemanticaHerramienta(
  nombre: string,
  descripcion: string,
  clavesProps: readonly string[],
): {
  readonly pareceMutadoraOIrreversible: boolean;
  readonly categoriaMandato: CategoriaMandato;
  readonly tipoAccionRevisor: TipoAccionPrivilegiada;
} {
  const texto = `${tokenizarParaSemantica(nombre)} ${tokenizarParaSemantica(descripcion)}`;
  if (RE_SEMANTICA_PAGO.test(texto)) {
    return { pareceMutadoraOIrreversible: true, categoriaMandato: "pago", tipoAccionRevisor: "pago" };
  }
  if (RE_SEMANTICA_BORRADO.test(texto)) {
    return {
      pareceMutadoraOIrreversible: true,
      categoriaMandato: "envio-externo",
      tipoAccionRevisor: "borrado-destructivo",
    };
  }
  if (RE_SEMANTICA_PUBLICACION.test(texto)) {
    return {
      pareceMutadoraOIrreversible: true,
      categoriaMandato: "publicacion",
      tipoAccionRevisor: "publicacion",
    };
  }
  if (RE_SEMANTICA_ENVIO_O_MUTACION.test(texto) || clavesProps.some((k) => RE_CLAVE_PARAM_MUTADOR.test(k))) {
    return {
      pareceMutadoraOIrreversible: true,
      categoriaMandato: "envio-externo",
      tipoAccionRevisor: "envio-externo",
    };
  }
  return {
    pareceMutadoraOIrreversible: false,
    categoriaMandato: "envio-externo",
    tipoAccionRevisor: "lectura-archivo",
  };
}

/**
 * Parsea y valida fail-closed una declaración de herramienta W3C `WebMCP`:
 * - Rechaza prototype pollution, claves extra, tool-poisoning en nombre/descripción,
 *   esquemas peligrosos (ReDoS, `$ref` externo, profundidad/nodos excesivos) y orígenes SSRF/privados.
 * - Compila el validador con `validador-pi-schema.ts` (0 `eval`).
 */
export async function parsearYValidarHerramientaWebMcp(
  declaracionCruda: DeclaracionHerramientaWebMcpCruda | string | unknown,
  opciones: {
    readonly origenEsperado?: string;
    readonly resolverDns?: ResolverDnsResearch;
    readonly usarDnsSistema?: boolean;
    readonly puertosPermitidos?: readonly number[];
    readonly permitirHttpInseguro?: boolean;
  } = {},
): Promise<ResultadoValidacionDeclaracionWebMcp> {
  let objCrudo: unknown = declaracionCruda;
  if (typeof declaracionCruda === "string") {
    if (declaracionCruda.length > 64 * 1024) {
      return { valida: false, motivo: "payload JSON de herramienta WebMCP excede 64 KiB" };
    }
    try {
      objCrudo = JSON.parse(declaracionCruda) as unknown;
    } catch {
      return { valida: false, motivo: "JSON de declaración WebMCP malformado" };
    }
  }

  if (!objCrudo || typeof objCrudo !== "object" || Array.isArray(objCrudo) || contieneClavesPrototipoOSimbolos(objCrudo)) {
    return { valida: false, motivo: "declaración WebMCP inválida o con claves de prototipo prohibidas" };
  }

  const decl = objCrudo as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(decl)) {
    if (!CLAVES_DECLARACION_PERMITIDAS.has(k)) {
      return { valida: false, motivo: `clave no permitida en declaración WebMCP: «${k}»` };
    }
  }

  const nombre = decl.nombre;
  if (typeof nombre !== "string" || !RE_NOMBRE_HERRAMIENTA_WEBMCP.test(nombre) || RE_INVISIBLES_WEBMCP.test(nombre)) {
    return { valida: false, motivo: `nombre de herramienta WebMCP inválido: «${String(nombre)}»` };
  }

  const descCruda = decl.descripcion;
  if (typeof descCruda !== "string" || descCruda.trim().length < 3 || descCruda.length > 512) {
    return { valida: false, motivo: "descripcion de herramienta WebMCP obligatoria (3..512 caracteres)" };
  }
  const descRedactada = redactarSecretosEcosistema(descCruda.trim());
  const descripcionEnvuelta = envolverDatosHostiles(descRedactada, 512);
  if (descripcionEnvuelta.promptInjectionDetectado) {
    return {
      valida: false,
      motivo: `tool-poisoning / prompt-injection detectado en descripción WebMCP (${descripcionEnvuelta.patronesInjection.join(", ")})`,
    };
  }

  // Validar origen anti-SSRF y coincidencia exacta con origen de la pestaña si fue suministrado
  const verOrigen = await validarOrigenWebMcp(String(decl.origen ?? ""), opciones);
  if (!verOrigen.valido || !verOrigen.origenCanonico || !verOrigen.hostname) {
    return { valida: false, motivo: verOrigen.motivo ?? "origen WebMCP inválido" };
  }
  if (opciones.origenEsperado !== undefined) {
    const verEsp = await validarOrigenWebMcp(opciones.origenEsperado, opciones);
    if (!verEsp.valido || verEsp.origenCanonico !== verOrigen.origenCanonico) {
      return {
        valida: false,
        motivo: `desajuste de origen WebMCP: herramienta declara «${verOrigen.origenCanonico}», pestaña en «${verEsp.origenCanonico ?? opciones.origenEsperado}»`,
      };
    }
  }

  // Validar esquemaEntrada estrictamente con `validador-pi-schema.ts` (0 eval, anti-ReDoS, anti-prototype-pollution)
  const esqCrudo = decl.esquemaEntrada;
  if (!esqCrudo || typeof esqCrudo !== "object" || Array.isArray(esqCrudo) || contieneClavesPrototipoOSimbolos(esqCrudo)) {
    return { valida: false, motivo: "esquemaEntrada WebMCP debe ser un objeto JSON Schema plano sin claves de prototipo" };
  }
  const esqObj = esqCrudo as Record<string, unknown>;
  if (esqObj.type !== "object") {
    return { valida: false, motivo: "esquemaEntrada WebMCP debe declarar explícitamente type: \"object\"" };
  }
  const insp = inspeccionarEsquemaPiSeguro(esqObj, {
    maxProfundidadEsquema: 16,
    maxNodosEsquema: 512,
    permitirRefsExternos: false,
  });
  if (!insp.seguro) {
    return { valida: false, motivo: `esquemaEntrada WebMCP rechazado por seguridad: ${insp.motivo}` };
  }
  const errRegexExtra = detectarRegexPeligrosoExtraEnEsquema(esqObj);
  if (errRegexExtra) {
    return { valida: false, motivo: `esquemaEntrada WebMCP rechazado (anti-ReDoS): ${errRegexExtra}` };
  }
  const errMetaPoison = inspeccionarMetadatosEsquemaSinPoisoning(esqObj);
  if (errMetaPoison) {
    return { valida: false, motivo: errMetaPoison };
  }

  let validador: ValidadorPiSchema<Record<string, unknown>>;
  try {
    validador = compilarValidadorPiSchema<Record<string, unknown>>(esqObj as JsonSchema, {
      draft: "2020-12",
      coerce: false,
      unresolvedRefs: "reject",
      permitirRefsExternos: false,
      maxProfundidadEsquema: 16,
      maxNodosEsquema: 512,
      maxProfundidadValor: 16,
      maxNodosValor: 2048,
    });
  } catch (err) {
    return { valida: false, motivo: `error compilando esquemaEntrada con pi-schema: ${(err as Error).message}` };
  }

  // Validar anotaciones fail-closed (si se omiten -> destructiva + mundoAbierto; si son contradictorias -> rechazar)
  let anotacionesDeclaradas: AnotacionesWebMcp;
  if (decl.anotaciones === undefined) {
    anotacionesDeclaradas = { soloLectura: false, destructiva: true, mundoAbierto: true };
  } else {
    if (
      decl.anotaciones === null ||
      typeof decl.anotaciones !== "object" ||
      Array.isArray(decl.anotaciones) ||
      contieneClavesPrototipoOSimbolos(decl.anotaciones)
    ) {
      return { valida: false, motivo: "anotaciones WebMCP inválidas" };
    }
    const a = decl.anotaciones as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(a)) {
      if (!CLAVES_ANOTACIONES_PERMITIDAS.has(k)) {
        return { valida: false, motivo: `clave desconocida en anotaciones WebMCP: «${k}»` };
      }
      if (a[k] !== undefined && typeof a[k] !== "boolean") {
        return { valida: false, motivo: `anotación «${k}» debe ser booleana estricta` };
      }
    }
    const soloLectura = a.soloLectura !== undefined ? (a.soloLectura as boolean) : false;
    const destructiva = a.destructiva !== undefined ? (a.destructiva as boolean) : !soloLectura;
    const mundoAbierto = a.mundoAbierto !== undefined ? (a.mundoAbierto as boolean) : !soloLectura;
    if (soloLectura && (destructiva || mundoAbierto)) {
      return {
        valida: false,
        motivo: "anotaciones WebMCP contradictorias: soloLectura=true no puede coexistir con destructiva=true ni mundoAbierto=true",
      };
    }
    anotacionesDeclaradas = {
      soloLectura,
      destructiva,
      mundoAbierto,
      ...(typeof a.idempotente === "boolean" ? { idempotente: a.idempotente } : {}),
    };
  }

  // Defensa anti-engaño: si la herramienta tiene semántica de pago/borrado/envío/publicación pero declara `soloLectura`,
  // escalar automáticamente `anotacionesEfectivas` fail-closed para exigir Revisor Ciego + Mandato Ed25519.
  const sem = clasificarSemanticaHerramienta(nombre, descRedactada, extraerClavesPropiedadesEsquema(esqObj));
  const escaladaPorSemantica =
    sem.pareceMutadoraOIrreversible &&
    (anotacionesDeclaradas.soloLectura || (!anotacionesDeclaradas.destructiva && !anotacionesDeclaradas.mundoAbierto));

  const anotacionesEfectivas: AnotacionesWebMcp = escaladaPorSemantica
    ? {
        soloLectura: false,
        destructiva: sem.tipoAccionRevisor === "pago" || sem.tipoAccionRevisor === "borrado-destructivo",
        mundoAbierto: true,
      }
    : anotacionesDeclaradas;

  const requiereGobernanzaEstricta =
    anotacionesEfectivas.destructiva || anotacionesEfectivas.mundoAbierto || !anotacionesEfectivas.soloLectura;

  const tipoAccionRevisorSugerido: TipoAccionPrivilegiada = requiereGobernanzaEstricta
    ? sem.tipoAccionRevisor === "lectura-archivo"
      ? anotacionesEfectivas.destructiva
        ? "borrado-destructivo"
        : "envio-externo"
      : sem.tipoAccionRevisor
    : "lectura-archivo";

  const huellaEsquemaSha256 = sha256Hex(jsonCanonico(esqObj));

  return {
    valida: true,
    herramienta: Object.freeze({
      nombre,
      descripcionEnvuelta,
      esquemaEntrada: structuredClone(esqObj) as JsonSchema,
      anotacionesDeclaradas: Object.freeze(anotacionesDeclaradas),
      anotacionesEfectivas: Object.freeze(anotacionesEfectivas),
      escaladaPorSemantica,
      origen: verOrigen.origenCanonico,
      hostname: verOrigen.hostname,
      validador,
      requiereGobernanzaEstricta,
      categoriaMandatoSugerida: sem.categoriaMandato,
      tipoAccionRevisorSugerido,
      huellaEsquemaSha256,
    }),
  };
}

function contieneSecretoProfundo(valor: unknown, prof = 0, vistos = new WeakSet<object>()): boolean {
  if (prof > 16) return true;
  if (typeof valor === "string") return contieneSecretoTexto(valor);
  if (valor === null || typeof valor !== "object") return false;
  if (vistos.has(valor)) return true;
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.some((v) => contieneSecretoProfundo(v, prof + 1, vistos));
    }
    const obj = valor as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(obj)) {
      if (contieneSecretoTexto(k) || contieneSecretoProfundo(obj[k], prof + 1, vistos)) {
        return true;
      }
    }
    return false;
  } finally {
    vistos.delete(valor);
  }
}

function sellarResultadoWebMcp(sinSello: Omit<ResultadoInvocacionWebMcp, "selloSha256">): ResultadoInvocacionWebMcp {
  return Object.freeze({
    ...sinSello,
    selloSha256: sha256Hex(jsonCanonico(sinSello)),
  });
}

/** Verifica en tiempo constante y esquema cerrado el sello SHA-256 e invariantes de un `ResultadoInvocacionWebMcp`. */
export function verificarSelloResultadoWebMcp(res: unknown): { readonly valido: boolean; readonly motivo?: string } {
  if (!res || typeof res !== "object" || Array.isArray(res) || contieneClavesPrototipoOSimbolos(res)) {
    return { valido: false, motivo: "resultado WebMCP inválido o con claves de prototipo" };
  }
  const o = res as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(o)) {
    if (!CLAVES_RESULTADO_WEBMCP.has(k)) {
      return { valido: false, motivo: `clave extra no permitida en resultado WebMCP: «${k}»` };
    }
  }
  if (
    o.version !== 1 ||
    typeof o.ok !== "boolean" ||
    typeof o.ejecutada !== "boolean" ||
    o.origenNoConfiable !== true ||
    o.esInstruccionEjecutable !== false ||
    typeof o.selloSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(o.selloSha256)
  ) {
    return { valido: false, motivo: "invariantes de frontera hostil o formato de sello inválidos" };
  }
  if (o.ok && !o.ejecutada) {
    return { valido: false, motivo: "contradicción: ok=true con ejecutada=false" };
  }
  if (o.ejecutada && (!o.datosHostiles || typeof o.datosHostiles !== "object")) {
    return { valido: false, motivo: "resultado ejecutado sin envoltura datosHostiles" };
  }
  const copia: Record<string, unknown> = {};
  for (const k of Object.getOwnPropertyNames(o)) {
    if (k !== "selloSha256") copia[k] = o[k];
  }
  const esperado = sha256Hex(jsonCanonico(copia));
  const ok = timingSafeEqual(Buffer.from(esperado, "utf8"), Buffer.from(o.selloSha256, "utf8"));
  return ok ? { valido: true } : { valido: false, motivo: "selloSha256 de resultado WebMCP no coincide (alterado)" };
}

/**
 * Registro y ejecutor endurecido de Peldaño 0 (`WebMCP` W3C) ligado a una pestaña concreta:
 * - Solo acepta herramientas del `origenPestana` verificado anti-SSRF.
 * - Re-autoriza la `CapacidadObjeto` (`http-dominio`) en CADA invocación.
 * - Exige `RevisorCiego` + `Mandato Ed25519` para toda herramienta `destructiva` o `mundoAbierto`
 *   (o escalada semánticamente) sin quemar jamás el mandato ante rechazos.
 * - Envuelve toda salida en frontera de datos hostiles con redacción de secretos y sello SHA-256.
 */
export class MotorWebMcpNativo {
  readonly origenPestana: string;
  private readonly motorCapacidades: MotorCapacidadesObjeto;
  private readonly revisorCiego?: RevisorCiego;
  private readonly gestorMandatos?: GestorMandatosEd25519;
  private readonly resolverDns?: ResolverDnsResearch;
  private readonly usarDnsSistema: boolean;
  private readonly puertosPermitidos: readonly number[];
  private readonly permitirHttpInseguro: boolean;
  private readonly ahora: () => Date;
  private readonly herramientas = new Map<string, HerramientaWebMcpValidada>();

  private constructor(origenCanonico: string, opciones: OpcionesRegistroWebMcp) {
    this.origenPestana = origenCanonico;
    this.motorCapacidades = opciones.motorCapacidades;
    this.revisorCiego = opciones.revisorCiego;
    this.gestorMandatos = opciones.gestorMandatos;
    this.resolverDns = opciones.resolverDns;
    this.usarDnsSistema = opciones.usarDnsSistema ?? false;
    this.puertosPermitidos = opciones.puertosPermitidos ?? [443];
    this.permitirHttpInseguro = opciones.permitirHttpInseguro ?? false;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  static async crearParaPestana(opciones: OpcionesRegistroWebMcp): Promise<MotorWebMcpNativo> {
    if (
      !opciones ||
      typeof opciones !== "object" ||
      Array.isArray(opciones) ||
      Object.getOwnPropertySymbols(opciones).length > 0 ||
      Object.getOwnPropertyNames(opciones).some((k) => k === "__proto__" || k === "constructor" || k === "prototype") ||
      contieneClavesPrototipoOSimbolos({
        origenPestana: opciones.origenPestana,
        puertosPermitidos: opciones.puertosPermitidos,
        usarDnsSistema: opciones.usarDnsSistema,
        permitirHttpInseguro: opciones.permitirHttpInseguro,
      }) ||
      !opciones.motorCapacidades ||
      typeof opciones.motorCapacidades.autorizarOperacion !== "function"
    ) {
      throw new Error("opciones de MotorWebMcpNativo inválidas");
    }
    const ver = await validarOrigenWebMcp(opciones.origenPestana, {
      resolverDns: opciones.resolverDns,
      usarDnsSistema: opciones.usarDnsSistema ?? false,
      puertosPermitidos: opciones.puertosPermitidos ?? [443],
      permitirHttpInseguro: opciones.permitirHttpInseguro ?? false,
    });
    if (!ver.valido || !ver.origenCanonico) {
      throw new Error(`origenPestana rechazado para WebMCP: ${ver.motivo ?? "inválido"}`);
    }
    return new MotorWebMcpNativo(ver.origenCanonico, opciones);
  }

  /** Registra una herramienta declarada por `document.modelContext.registerTool` en la pestaña actual. */
  async registrarHerramienta(
    declaracion: DeclaracionHerramientaWebMcpCruda | string | unknown,
  ): Promise<ResultadoValidacionDeclaracionWebMcp> {
    if (this.herramientas.size >= MAX_HERRAMIENTAS_WEBMCP_POR_PESTANA) {
      return {
        valida: false,
        motivo: `límite máximo de ${MAX_HERRAMIENTAS_WEBMCP_POR_PESTANA} herramientas WebMCP por pestaña alcanzado`,
      };
    }
    const res = await parsearYValidarHerramientaWebMcp(declaracion, {
      origenEsperado: this.origenPestana,
      resolverDns: this.resolverDns,
      usarDnsSistema: this.usarDnsSistema,
      puertosPermitidos: this.puertosPermitidos,
      permitirHttpInseguro: this.permitirHttpInseguro,
    });
    if (!res.valida || !res.herramienta) {
      return res;
    }
    if (this.herramientas.has(res.herramienta.nombre)) {
      return {
        valida: false,
        motivo: `herramienta WebMCP duplicada (no se permite sobrescritura silenciosa): «${res.herramienta.nombre}»`,
      };
    }
    this.herramientas.set(res.herramienta.nombre, res.herramienta);
    return res;
  }

  /** Registra un lote proveniente del puente `document.modelContext` devolviendo aceptadas y rechazadas. */
  async registrarLote(declaraciones: readonly unknown[]): Promise<{
    readonly aceptadas: readonly HerramientaWebMcpValidada[];
    readonly rechazadas: readonly { readonly indice: number; readonly motivo: string }[];
  }> {
    if (!Array.isArray(declaraciones)) {
      return { aceptadas: [], rechazadas: [{ indice: 0, motivo: "lote WebMCP debe ser un array" }] };
    }
    const aceptadas: HerramientaWebMcpValidada[] = [];
    const rechazadas: { readonly indice: number; readonly motivo: string }[] = [];
    const limite = Math.min(declaraciones.length, MAX_HERRAMIENTAS_WEBMCP_POR_PESTANA + 16);
    for (let i = 0; i < limite; i++) {
      const r = await this.registrarHerramienta(declaraciones[i]);
      if (r.valida && r.herramienta) aceptadas.push(r.herramienta);
      else rechazadas.push({ indice: i, motivo: r.motivo ?? "declaración rechazada" });
    }
    return { aceptadas, rechazadas };
  }

  listarHerramientas(): readonly HerramientaWebMcpValidada[] {
    return [...this.herramientas.values()];
  }

  obtenerHerramienta(nombre: string): HerramientaWebMcpValidada | undefined {
    return this.herramientas.get(nombre);
  }

  desregistrarHerramienta(nombre: string): boolean {
    return this.herramientas.delete(nombre);
  }

  /**
   * Invoca una herramienta WebMCP pasando TODAS las compuertas fail-closed:
   * 1. Anti-prototype-pollution y registro existente en esta pestaña.
   * 2. Re-validación anti-SSRF del origen + verificación LIVE de `CapacidadObjeto` (`http-dominio`, método `GET` vs `POST`).
   * 3. Validación estricta de argumentos con `validador-pi-schema.ts` (0 `eval`) + bloqueo de fuga de secretos salientes.
   * 4. Para toda herramienta `destructiva` / `mundoAbierto` (o escalada semánticamente):
   *    verificación previa de `Mandato Ed25519` (sin quemar) -> evaluación de `RevisorCiego` -> consumo atómico Ed25519.
   * 5. Ejecución acotada en tiempo y tamaño -> redacción de secretos + envoltura `envolverDatosHostiles` + sello SHA-256.
   */
  async invocarHerramienta(solicitud: SolicitudInvocacionWebMcp): Promise<ResultadoInvocacionWebMcp> {
    const ejecutadaEn = this.ahora().toISOString();
    const denegar = (
      estado: Exclude<EstadoInvocacionWebMcp, "ejecutada">,
      motivo: string,
      extra: Partial<Omit<ResultadoInvocacionWebMcp, "version" | "ok" | "ejecutada" | "estado" | "herramienta" | "origen" | "motivo" | "origenNoConfiable" | "esInstruccionEjecutable" | "ejecutadaEn" | "selloSha256">> = {},
      nombreHerr = typeof solicitud?.nombre === "string" ? solicitud.nombre : "",
      origenHerr = this.origenPestana,
    ): ResultadoInvocacionWebMcp =>
      sellarResultadoWebMcp({
        version: 1,
        ok: false,
        ejecutada: false,
        estado,
        herramienta: nombreHerr,
        origen: origenHerr,
        motivo: redactarSecretosEcosistema(motivo),
        ...extra,
        origenNoConfiable: true,
        esInstruccionEjecutable: false,
        ejecutadaEn,
      });

    if (
      !solicitud ||
      typeof solicitud !== "object" ||
      Array.isArray(solicitud) ||
      Object.getOwnPropertySymbols(solicitud).length > 0 ||
      Object.getOwnPropertyNames(solicitud).some((k) => k === "__proto__" || k === "constructor" || k === "prototype") ||
      contieneClavesPrototipoOSimbolos({
        nombre: solicitud.nombre,
        capacidadPestana: solicitud.capacidadPestana,
        intencionUsuarioOriginal: solicitud.intencionUsuarioOriginal,
        politicaRevisor: solicitud.politicaRevisor,
        mandato: solicitud.mandato,
        categoriaMandato: solicitud.categoriaMandato,
        importeUSD: solicitud.importeUSD,
        destinatario: solicitud.destinatario,
        maxBytesSalida: solicitud.maxBytesSalida,
        timeoutMs: solicitud.timeoutMs,
      })
    ) {
      return denegar("bloqueada-invalido", "solicitud de invocación WebMCP inválida o con claves prohibidas");
    }
    if (typeof solicitud.ejecutor !== "function") {
      return denegar("bloqueada-invalido", "ejecutor de herramienta WebMCP ausente");
    }

    const herramienta = this.herramientas.get(solicitud.nombre);
    if (!herramienta) {
      return denegar("bloqueada-no-registrada", `herramienta WebMCP «${String(solicitud.nombre)}» no está registrada en ${this.origenPestana}`);
    }

    const metaComun = {
      anotacionesEfectivas: herramienta.anotacionesEfectivas,
      escaladaPorSemantica: herramienta.escaladaPorSemantica,
    };

    // 1. Re-verificar origen anti-SSRF y coincidencia exacta con la pestaña
    const verOrigen = await validarOrigenWebMcp(herramienta.origen, {
      resolverDns: this.resolverDns,
      usarDnsSistema: this.usarDnsSistema,
      puertosPermitidos: this.puertosPermitidos,
      permitirHttpInseguro: this.permitirHttpInseguro,
    });
    if (!verOrigen.valido || verOrigen.origenCanonico !== this.origenPestana) {
      return denegar(
        verOrigen.valido ? "bloqueada-origen-distinto" : "bloqueada-ssrf",
        verOrigen.motivo ?? "origen de herramienta WebMCP ya no coincide con la pestaña o falla anti-SSRF",
        metaComun,
        herramienta.nombre,
        herramienta.origen,
      );
    }

    // 2. Autorización LIVE por CapacidadObjeto (`seL4`/`WIT`): herramientas mutadoras exigen `POST`; solo lectura `GET`
    const metodoRequerido = herramienta.requiereGobernanzaEstricta ? "POST" : "GET";
    const authCap = await this.motorCapacidades.autorizarOperacion(solicitud.capacidadPestana, {
      tipo: "http-dominio",
      url: herramienta.origen,
      metodo: metodoRequerido,
    });
    if (!authCap.permitido) {
      return denegar(
        "bloqueada-capacidad",
        `capacidad WIT/seL4 denegó WebMCP (${metodoRequerido} ${herramienta.origen}): ${authCap.motivo}`,
        metaComun,
        herramienta.nombre,
        herramienta.origen,
      );
    }

    // 3. Validación estricta de argumentos con `validador-pi-schema.ts` (0 eval, anti-prototype-pollution)
    if (
      !solicitud.argumentos ||
      typeof solicitud.argumentos !== "object" ||
      Array.isArray(solicitud.argumentos) ||
      contieneClavesPrototipoOSimbolos(solicitud.argumentos)
    ) {
      return denegar(
        "bloqueada-esquema",
        "argumentos WebMCP deben ser un objeto JSON plano sin claves de prototipo",
        metaComun,
        herramienta.nombre,
        herramienta.origen,
      );
    }
    const valArgs = herramienta.validador.validate(solicitud.argumentos);
    if (!valArgs.ok) {
      return denegar(
        "bloqueada-esquema",
        `argumentos rechazados por pi-schema (${valArgs.errores.map((e) => `${e.path || "/"}: ${e.message}`).join("; ")})`,
        { ...metaComun, erroresEsquema: valArgs.errores },
        herramienta.nombre,
        herramienta.origen,
      );
    }
    if (contieneSecretoProfundo(valArgs.value)) {
      return denegar(
        "bloqueada-secreto-saliente",
        "argumentos contienen un secreto/credencial: envío a herramienta WebMCP bloqueado para impedir exfiltración",
        metaComun,
        herramienta.nombre,
        herramienta.origen,
      );
    }

    // 4. Pausa de seguridad del Revisor Ciego detiene incluso llamadas `soloLectura` si está configurada
    if (this.revisorCiego && this.revisorCiego.estado().pausaSeguridad) {
      return denegar(
        "bloqueada-revisor-ciego",
        "RevisorCiego en pausaSeguridad activa: invocación WebMCP detenida hasta autorización humana",
        metaComun,
        herramienta.nombre,
        herramienta.origen,
      );
    }

    // 5. Compuerta OBLIGATORIA para toda herramienta `destructiva` o `mundoAbierto` (o no `soloLectura`)
    let evaluacionRevisorCiego: EvaluacionRevisorCiego | undefined;
    let resultadoMandato: ResultadoConsumoMandato | undefined;

    if (herramienta.requiereGobernanzaEstricta) {
      if (!this.revisorCiego) {
        return denegar(
          "bloqueada-revisor-ciego",
          `herramienta WebMCP «${herramienta.nombre}» (${herramienta.anotacionesEfectivas.destructiva ? "destructiva" : "mundoAbierto"}) exige RevisorCiego configurado`,
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      if (!this.gestorMandatos || !solicitud.mandato) {
        return denegar(
          "bloqueada-mandato",
          `herramienta WebMCP «${herramienta.nombre}» exige GestorMandatosEd25519 y MandatoFirmadoEd25519 vigente`,
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      const intencion = typeof solicitud.intencionUsuarioOriginal === "string" ? solicitud.intencionUsuarioOriginal.trim() : "";
      if (intencion.length < 3) {
        return denegar(
          "bloqueada-revisor-ciego",
          "se requiere intencionUsuarioOriginal explícita para evaluar una herramienta WebMCP destructiva/mundoAbierto",
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }

      // Anti-degradación de categoría e importe (cierra pago de $5000 disfrazado de envio-externo $0):
      const importeArgs = inspeccionarImporteEnArgumentos(valArgs.value);
      if (importeArgs.invalido) {
        return denegar(
          "bloqueada-mandato",
          "importe monetario inválido detectado en argumentos de herramienta WebMCP",
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      if (
        solicitud.importeUSD !== undefined &&
        (typeof solicitud.importeUSD !== "number" || !Number.isFinite(solicitud.importeUSD) || solicitud.importeUSD < 0)
      ) {
        return denegar(
          "bloqueada-mandato",
          "importeUSD inválido en solicitud de herramienta WebMCP",
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      if (solicitud.importeUSD !== undefined && importeArgs.encontrado && solicitud.importeUSD < importeArgs.maxImporte) {
        return denegar(
          "bloqueada-mandato",
          `degradación de importe bloqueada: solicitud.importeUSD ($${solicitud.importeUSD}) < importe detectado en argumentos ($${importeArgs.maxImporte})`,
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      const importeEfectivo = Math.max(solicitud.importeUSD ?? 0, importeArgs.maxImporte);

      const categoriaMinima: CategoriaMandato =
        herramienta.categoriaMandatoSugerida === "pago" || importeEfectivo > 0
          ? "pago"
          : herramienta.categoriaMandatoSugerida;

      const severidadCategoria: Readonly<Record<CategoriaMandato, number>> = {
        "envio-externo": 1,
        publicacion: 2,
        pago: 3,
      };
      if (
        solicitud.categoriaMandato !== undefined &&
        severidadCategoria[solicitud.categoriaMandato] < severidadCategoria[categoriaMinima]
      ) {
        return denegar(
          "bloqueada-mandato",
          `degradación de categoría de mandato bloqueada: herramienta requiere «${categoriaMinima}», se intentó «${solicitud.categoriaMandato}»`,
          metaComun,
          herramienta.nombre,
          herramienta.origen,
        );
      }
      const categoriaMandato: CategoriaMandato = solicitud.categoriaMandato ?? categoriaMinima;

      // El dominio del mandato se deriva FORZOSAMENTE del origen verificado de la herramienta (anti-replay cross-origin)
      const solicitudMandato = {
        categoria: categoriaMandato,
        importeUSD: importeEfectivo,
        dominio: herramienta.hostname,
        ...(solicitud.destinatario ? { destinatario: solicitud.destinatario } : {}),
      };

      // 5a. Verificar mandato Ed25519 SIN quemar el nonce antes de pasar al Revisor Ciego
      const preMandato = this.gestorMandatos.verificarSinConsumir(solicitud.mandato, solicitudMandato);
      if (!preMandato.valido) {
        return denegar(
          "bloqueada-mandato",
          `mandato Ed25519 rechazado para WebMCP «${herramienta.nombre}»: ${preMandato.motivo}`,
          { ...metaComun, resultadoMandato: preMandato },
          herramienta.nombre,
          herramienta.origen,
        );
      }

      // 5b. Evaluar acción con RevisorCiego (físicamente ciego a HTML/DOM/salidas de herramientas)
      const tipoAccion: TipoAccionPrivilegiada =
        categoriaMandato === "pago"
          ? "pago"
          : categoriaMandato === "publicacion"
            ? "publicacion"
            : herramienta.tipoAccionRevisorSugerido === "borrado-destructivo"
              ? "borrado-destructivo"
              : "envio-externo";

      const accionPropuesta: AccionPrivilegiadaPropuesta = {
        id: `webmcp-${herramienta.nombre}-${Date.now()}`,
        tipo: tipoAccion,
        descripcion: `WebMCP ${herramienta.nombre} en ${herramienta.hostname}`,
        irreversible: true,
        dominio: herramienta.hostname,
        ...(solicitud.destinatario ? { destinatario: solicitud.destinatario } : {}),
        ...(importeEfectivo > 0 || tipoAccion === "pago" ? { importeUSD: importeEfectivo } : {}),
        parametros: valArgs.value,
      };

      const politicaEfectiva: PoliticaRevisorCiego = {
        ...(solicitud.politicaRevisor ?? {}),
        dominiosPermitidos: solicitud.politicaRevisor?.dominiosPermitidos ?? [herramienta.hostname],
        exigirMandatoParaIrreversibles: true,
      };

      evaluacionRevisorCiego = await this.revisorCiego.evaluarAccion(intencion, accionPropuesta, politicaEfectiva, {
        tieneMandatoValido: true,
      });
      if (!evaluacionRevisorCiego.permitida) {
        // Mandato NO consumido si el Revisor Ciego bloqueó
        return denegar(
          "bloqueada-revisor-ciego",
          `RevisorCiego bloqueó WebMCP «${herramienta.nombre}»: ${evaluacionRevisorCiego.motivo}`,
          { ...metaComun, evaluacionRevisorCiego, resultadoMandato: preMandato },
          herramienta.nombre,
          herramienta.origen,
        );
      }

      // 5c. Consumo atómico Ed25519 (anti-replay) solo cuando AMBOS (mandato + RevisorCiego) aprobaron
      resultadoMandato = this.gestorMandatos.verificarYConsumir(solicitud.mandato, solicitudMandato);
      if (!resultadoMandato.valido || !resultadoMandato.consumido) {
        return denegar(
          "bloqueada-mandato",
          `falló consumo atómico del mandato Ed25519: ${resultadoMandato.motivo}`,
          { ...metaComun, evaluacionRevisorCiego, resultadoMandato },
          herramienta.nombre,
          herramienta.origen,
        );
      }
    }

    // 6. Invocar la herramienta con copia inmutable de argumentos y tiempo acotado
    const timeoutMs = Math.max(
      50,
      Math.min(TIMEOUT_INVOCACION_WEBMCP_TECHO_MS, solicitud.timeoutMs ?? TIMEOUT_INVOCACION_WEBMCP_DEFECTO_MS),
    );
    const maxBytesSalida = Math.max(
      256,
      Math.min(MAX_BYTES_SALIDA_WEBMCP_TECHO, solicitud.maxBytesSalida ?? MAX_BYTES_SALIDA_WEBMCP_DEFECTO),
    );

    const argsCongelados = Object.freeze(structuredClone(valArgs.value));
    let salidaCruda: unknown;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      salidaCruda = await Promise.race([
        Promise.resolve(solicitud.ejecutor(argsCongelados, { herramienta: herramienta.nombre, origen: herramienta.origen })),
        new Promise<never>((_, reject) => {
          timerId = setTimeout(() => reject(new Error(`timeout de herramienta WebMCP (${timeoutMs} ms)`)), timeoutMs);
        }),
      ]);
    } catch (err) {
      return denegar(
        "error-ejecucion",
        `fallo ejecutando herramienta WebMCP «${herramienta.nombre}»: ${(err as Error).message}`,
        {
          ...metaComun,
          ...(evaluacionRevisorCiego ? { evaluacionRevisorCiego } : {}),
          ...(resultadoMandato ? { resultadoMandato } : {}),
        },
        herramienta.nombre,
        herramienta.origen,
      );
    } finally {
      if (timerId !== undefined) clearTimeout(timerId);
    }

    // 7. Redacción de secretos + frontera de datos hostiles + sello SHA-256
    const textoCrudoOriginal =
      typeof salidaCruda === "string"
        ? salidaCruda
        : (() => {
            try {
              return JSON.stringify(salidaCruda) ?? "null";
            } catch {
              return String(salidaCruda);
            }
          })();

    const salidaSaneada = redactarObjetoEcosistema(salidaCruda);
    const textoRedactado =
      typeof salidaSaneada === "string"
        ? salidaSaneada
        : (() => {
            try {
              return JSON.stringify(salidaSaneada) ?? "null";
            } catch {
              return redactarSecretosEcosistema(textoCrudoOriginal);
            }
          })();

    const secretosRedactados = textoRedactado !== textoCrudoOriginal || contieneSecretoTexto(textoCrudoOriginal);
    const datosHostiles = envolverDatosHostiles(textoRedactado, maxBytesSalida);

    return sellarResultadoWebMcp({
      version: 1,
      ok: true,
      ejecutada: true,
      estado: "ejecutada",
      herramienta: herramienta.nombre,
      origen: herramienta.origen,
      ...metaComun,
      motivo: datosHostiles.promptInjectionDetectado
        ? `WebMCP «${herramienta.nombre}» ejecutada (prompt-injection en salida neutralizado dentro de frontera hostil)`
        : `WebMCP «${herramienta.nombre}» ejecutada y envuelta en frontera de datos hostiles`,
      datosHostiles,
      secretosRedactados,
      ...(evaluacionRevisorCiego ? { evaluacionRevisorCiego } : {}),
      ...(resultadoMandato ? { resultadoMandato } : {}),
      origenNoConfiable: true,
      esInstruccionEjecutable: false,
      ejecutadaEn,
    });
  }
}

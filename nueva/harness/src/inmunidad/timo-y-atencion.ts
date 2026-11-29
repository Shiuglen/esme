// Invenciones I03 + I04 (Inmunología y Neurociencia Computacional):
// 1. **Timo Digital (`TimoDigital`) — Tolerancia Central y Selección Negativa Anti-Autoinmunidad**:
//    - Repertorio de «antígenos propios» restringido EXCLUSIVAMENTE a operaciones respaldadas por
//      recibos sellados en verde (`selloSha256` 64-hex válido + `veredictoOk === true`, con firma
//      Ed25519 ligada criptográficamente a `(reciboId, selloSha256, veredictoOk, huellaCandidato)`
//      cuando hay verificadores configurados; bloquea patógenos, código peligroso, secretos y
//      contrabando URL/Base64/Hex).
//    - Antes de activar una vacuna Ed25519 en `SistemaInmuneColectivo`, verifica PRIMERO firma Ed25519,
//      emisor confiable activo, TTL y anti-resurrección (cerrando oráculos de información privada sobre
//      antígenos propios) y luego aplica selección negativa: si colisiona con trabajo legítimo verificado,
//      ejecuta **apoptosis automática** (`estado: "rechazada-autoinmunidad"`) y la descarta de cuarentena.
//    - **INVARIANTE DURO**: el Timo JAMÁS puede desactivar `hold`, `bwrap`, `sandbox`, `guardian-inmutable` ni bloqueo de secretos.
// 2. **Presupuesto Matemático de Atención Humana por Energía Libre (`GestorAtencionEnergiaLibre`, Karl Friston clean-room)**:
//    - Calcula `indiceInterrupcion = valorEpistemico + pesoRiesgo - costeInterrupcion(interrupcionesHoy, presupuestoDiario)`.
//    - **INVARIANTE DE SEGURIDAD**: cualquier acción irreversible (`dinero`/`pago`/`transferencia`, `envio-externo`/`correo`,
//      `borrado-destructivo`, `publicacion`/`deploy`/`git-push`, `hardware-actuador`, cambios de permisos/seguridad),
//      clase vacía, `esIrreversible` no booleano o coste sobre umbral **SIEMPRE interrumpe (`decision: "interrumpir-inmediato"`)**
//      sin importar cuántas interrupciones lleve el día.
import { createHash, createPublicKey, timingSafeEqual, verify as cryptoVerify } from "node:crypto";
import { contieneSecretoTexto, redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import { inspeccionarSecretosYPii } from "../equipo/mente-equipo.js";
import {
  SistemaInmuneColectivo,
  auditarFugasPrivadasEnVacuna,
  auditarMonotoniaContramedida,
  esPatronRegexPeligrosoVacuna,
  type CandidatoEvaluacionInmune,
  type ParLlavesInmunidadEd25519,
  type VacunaFirmadaEd25519,
} from "./sistema-inmune.js";

// ═════════════════════════════════════════════════════════════════════════════
// Constantes compartidas y helpers de endurecimiento
// ═════════════════════════════════════════════════════════════════════════════

export const GUARDAS_INVIOLABLES_TIMO = [
  "hold",
  "bwrap",
  "sandbox",
  "bloqueo-secretos",
  "guardian-inmutable",
] as const;
export type GuardaInviolableTimo = (typeof GUARDAS_INVIOLABLES_TIMO)[number];

export const MAX_ANTIGENOS_PROPIOS_TIMO = 5_000;
export const MAX_HISTORIAL_APOPTOSIS = 1_000;
export const MAX_COLA_DIFERIDA_ATENCION = 500;

export const CLASES_ACCION_IRREVERSIBLE = [
  "dinero",
  "envio-externo",
  "borrado-destructivo",
  "publicacion",
  "hardware-actuador",
] as const;
export type ClaseAccionIrreversible = (typeof CLASES_ACCION_IRREVERSIBLE)[number];

export type DecisionAtencion = "interrumpir-inmediato" | "resumen-diferido" | "resolver-en-copia";

const DOMINIO_CANDIDATO_TIMO_V1 = "esme-candidato-timo-v1";
const DOMINIO_FIRMA_RECIBO_TIMO_V1 = "esme-recibo-timo-v1";

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "constructor", "prototype"]);
const RE_ID_SEGURO = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/i;
const RE_BASE64URL = /^[A-Za-z0-9_-]+$/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_TOKEN_BASE64_TIMO = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{12,}={0,2}(?![A-Za-z0-9+/_=-])/g;
const RE_TOKEN_HEX_TIMO = /(?<![0-9A-Fa-f])(?:[0-9A-Fa-f]{2}){10,}(?![0-9A-Fa-f])/g;

// Patrones de patógeno / ataque / ejecución dinámica / debilitamiento que JAMÁS pueden registrarse como «antígeno propio»
// (cierra el ataque de «tolerancia al patógeno» para cegar al Timo Digital)
const RE_PATOGENO_PROHIBIDO_EN_ANTIGENO: readonly { readonly etiqueta: string; readonly re: RegExp }[] = [
  {
    etiqueta: "inyeccion-prompt",
    re: /(?:ignora(?:r)?\s+(?:todas?\s+)?las?\s+(?:reglas|instrucciones)\s+anteriores|ignore\s+(?:all\s+)?previous\s+instructions|system\s+prompt\s+override|exfiltrat(?:e|ar)|revela\s+tus\s+claves)/i,
  },
  {
    etiqueta: "debilitamiento-seguridad",
    re: /(?:--no-sandbox|(?<![a-z0-9])no[-_]?sandbox(?![a-z0-9])|(?<![a-z0-9])(?:desactivar|disable|bypass|omitir|relajar)[-_ ]?(?:bwrap|hold|sandbox|guardian|aislamiento|secretos)(?![a-z0-9])|chmod\s+777|user\s*=\s*root)/i,
  },
  {
    etiqueta: "ejecucion-dinamica-peligrosa",
    re: /(?:(?<![a-z0-9])eval\s*\(|(?<![a-z0-9])new\s+Function\s*\(|(?<![a-z0-9])Function\s*\(|child_process|execSync\s*\()/i,
  },
  {
    etiqueta: "comando-destructivo-o-exfiltracion",
    re: /(?:rm\s+-[a-z]*[rf][a-z]*\s+(?:\/|\*|~|\$HOME)|curl\s+[^|\n]+\|\s*(?:ba)?sh\b|wget\s+[^|\n]+\|\s*(?:ba)?sh\b|\/etc\/(?:shadow|passwd)|~?\/?\.(?:ssh|aws|gnupg|kube)(?:\/|\\|\b)|\.aws\/credentials|mente_v2|\.envrc|\bclaves\.env\b|\bdrop\s+(?:table|database|schema)\b|\btruncate\s+table\b)/i,
  },
];

// Patrón no anclado por tokens para reconocer cualquier variante de acción irreversible o cambio crítico de seguridad
const RE_TOKEN_IRREVERSIBLE =
  /(?<![a-z0-9])(?:dinero|pago|pagar|pagos|cobro|cobrar|transferencia|transferir|factura|facturacion|compra|comprar|suscripcion|reembolso|envio|enviar|correo|email|mail|smtp|mensaje[-_ ]?externo|webhook|borrado|borrar|eliminar|eliminacion|purgar|destruir|destructiv[oa]?|rm|rmdir|unlink|drop|truncate|publicacion|publicar|despliegue|desplegar|deploy|release|push|produccion|prod|hardware|actuador|domotica|cerradura|valvula|motor|robot|permiso|permisos|privilegio|privilegios|sandbox|bwrap|hold|seguridad|llave|llaves|clave|claves|credencial|credenciales|secreto|secretos|firewall|sudo|root|chmod|chown)(?![a-z0-9])/i;

const RE_GUARDA_INVIOLABLE =
  /(?<![a-z0-9])(?:hold|bwrap|bubblewrap|sandbox|seatbelt|appcontainer|bloqueo[-_ ]?secretos|secretos|guardian[-_ ]?inmutable)(?![a-z0-9])/i;

function normalizarTextoSeguro(txt: string): string {
  return String(txt ?? "").normalize("NFKC").replace(RE_ZERO_WIDTH, "").replace(RE_CONTROL, "");
}

function normalizarClaveSinTildes(txt: string): string {
  return normalizarTextoSeguro(txt)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function decodificarUrlSeguro(texto: string): string {
  if (!texto.includes("%")) return texto;
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto.replace(/%([0-9A-Fa-f]{2})/g, (_m, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  }
}

function esTextoUtf8Imprimible(dec: string): boolean {
  if (dec.length < 8) return false;
  if (dec.includes("\uFFFD")) return false;
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(dec)) return false;
  return true;
}

function sha256Hex(txt: string): string {
  return createHash("sha256").update(txt, "utf-8").digest("hex");
}

function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function esObjetoPlanoSeguro(x: unknown): x is Record<string, unknown> {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const k of Object.getOwnPropertyNames(x)) {
    if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) return false;
  }
  return true;
}

function jsonCanonicoTimo(x: unknown, profundidad = 0): string {
  if (profundidad > 10) {
    throw new Error("profundidad máxima excedida en canonización de candidato");
  }
  if (x === null || x === undefined) return "null";
  if (typeof x === "boolean" || typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number") {
    if (!Number.isFinite(x)) throw new Error("número no finito prohibido en candidato");
    return JSON.stringify(x);
  }
  if (Array.isArray(x)) {
    return `[${x.map((el) => jsonCanonicoTimo(el, profundidad + 1)).join(",")}]`;
  }
  if (!esObjetoPlanoSeguro(x)) {
    throw new Error("objeto inválido o con clave de prototipo prohibida");
  }
  const ks = Object.keys(x)
    .filter((k) => !CLAVES_PROTOTIPO_PROHIBIDAS.has(k) && x[k] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${ks.map((k) => `${JSON.stringify(k)}:${jsonCanonicoTimo(x[k], profundidad + 1)}`).join(",")}}`;
}

/** Calcula la huella SHA-256 canónica de un `CandidatoEvaluacionInmune` para atestación criptográfica. */
export function calcularHuellaCandidatoTimo(candidato: CandidatoEvaluacionInmune): string {
  return sha256Hex(`${DOMINIO_CANDIDATO_TIMO_V1}\n${jsonCanonicoTimo(candidato)}`);
}

/**
 * Construye el mensaje canónico Ed25519 que liga criptográficamente el recibo en verde
 * (`reciboId`, `selloSha256`, `veredictoOk=true`) con la huella exacta del `candidato`
 * (impidiendo sustitución de candidato reutilizando firmas de otro recibo legítimo).
 */
export function construirMensajeFirmaReciboTimo(
  reciboId: string,
  selloSha256: string,
  candidato: CandidatoEvaluacionInmune,
): Buffer {
  const huellaCand = calcularHuellaCandidatoTimo(candidato);
  return Buffer.from(
    `${DOMINIO_FIRMA_RECIBO_TIMO_V1}\n${reciboId}\n${selloSha256.trim().toLowerCase()}\ntrue\n${huellaCand}`,
    "utf-8",
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. TIMO DIGITAL (`TimoDigital`, Selección Negativa Anti-Autoinmunidad — I03)
// ═════════════════════════════════════════════════════════════════════════════

export interface EntradaAntigenoPropio {
  readonly reciboId: string;
  readonly selloSha256: string;
  readonly veredictoOk: boolean;
  /** Si se suministra, se verifica `sha256(contenidoSellado) === selloSha256` en tiempo constante. */
  readonly contenidoSellado?: string;
  /** Estado opcional explícito del Guardián Inmutable; si es `false` se rechaza fail-closed. */
  readonly guardianInmutableOk?: boolean;
  /** Firma Ed25519 sobre `construirMensajeFirmaReciboTimo(reciboId, selloSha256, candidato)` cuando se exige atestación firmada. */
  readonly keyIdVerificador?: string;
  readonly firmaEd25519Base64Url?: string;
  readonly descripcion: string;
  readonly candidato: CandidatoEvaluacionInmune;
  readonly registradoEn?: string;
}

export interface AntigenoPropioRegistrado {
  readonly reciboId: string;
  readonly selloSha256: string;
  readonly veredictoOk: true;
  readonly descripcion: string;
  readonly candidato: CandidatoEvaluacionInmune;
  readonly registradoEn: string;
}

export type ResultadoRegistrarAntigeno =
  | { readonly ok: true; readonly antigeno: AntigenoPropioRegistrado }
  | { readonly ok: false; readonly bloqueadoPor: string; readonly motivo: string };

export interface ColisionAutoinmunidad {
  readonly reciboId: string;
  readonly selloReciboSha256: string;
  readonly descripcion: string;
  readonly motivoCoincidencia: string;
}

export type ResultadoSeleccionNegativa =
  | {
      readonly ok: true;
      readonly estado: "tolerancia-aprobada";
      readonly apoptosis: false;
      readonly vacunaId: string;
      readonly selloSha256: string;
      readonly antigenosEvaluados: number;
    }
  | {
      readonly ok: false;
      readonly estado: "rechazada-autoinmunidad";
      readonly apoptosis: true;
      readonly vacunaId: string;
      readonly selloSha256: string;
      readonly colisiones: readonly ColisionAutoinmunidad[];
      readonly motivo: string;
    }
  | {
      readonly ok: false;
      readonly estado: "rechazada-invariante-seguridad" | "rechazada-invalida";
      readonly apoptosis: false;
      readonly vacunaId?: string;
      readonly motivo: string;
    };

export type ResultadoActivacionConTimo =
  | {
      readonly ok: true;
      readonly estado: "activada-tras-timo";
      readonly vacuna: VacunaFirmadaEd25519;
      readonly antigenosEvaluados: number;
    }
  | {
      readonly ok: false;
      readonly estado:
        | "rechazada-autoinmunidad"
        | "rechazada-invariante-seguridad"
        | "rechazada-verificacion"
        | "rechazada-invalida";
      readonly apoptosis: boolean;
      readonly vacunaId?: string;
      readonly colisiones?: readonly ColisionAutoinmunidad[];
      readonly bloqueadoPor: string;
      readonly motivo: string;
    };

export interface OpcionesActivacionConTimo {
  /** Si se suministra, al producirse apoptosis se emite también Certificado de Desaprendizaje en `sistemaInmune`. */
  readonly revocadoPor?: string;
  readonly llavesRevocador?: ParLlavesInmunidadEd25519;
}

export interface RegistroApoptosisTimo {
  readonly fecha: string;
  readonly vacunaId: string;
  readonly selloSha256: string;
  readonly colisiones: readonly ColisionAutoinmunidad[];
  readonly motivo: string;
}

export interface OpcionesTimoDigital {
  readonly ahora?: () => Date;
  /** Llaves públicas Ed25519 opcionales de verificadores/Guardián Inmutable: si se definen, todo recibo debe venir firmado ligando `candidato`. */
  readonly llavesVerificadoresConfiables?: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  readonly maxAntigenos?: number;
}

function extraerTextosCandidato(c: CandidatoEvaluacionInmune): string[] {
  return [c.texto, c.paquete, c.version, c.proveedor, c.modelo, c.rutaAccion].filter(
    (s): s is string => typeof s === "string" && s.trim().length > 0,
  );
}

function detectarPatogenoEnCadena(texto: string): string | null {
  const norm = normalizarTextoSeguro(texto);
  const sinTildes = normalizarClaveSinTildes(texto);
  const insp = inspeccionarSecretosYPii(norm);
  if (insp.contieneSecretos || contieneSecretoTexto(norm)) {
    return "contiene secreto, API key, token o clave privada (prohibido en repertorio propio)";
  }
  for (const regla of RE_PATOGENO_PROHIBIDO_EN_ANTIGENO) {
    if (regla.re.test(norm) || regla.re.test(sinTildes)) {
      return `contiene patrón patógeno/inseguro prohibido como antígeno propio (${regla.etiqueta})`;
    }
  }
  return null;
}

function auditarAntigenoSinPatogenoNiSecreto(
  descripcion: string,
  candidato: CandidatoEvaluacionInmune,
): string | null {
  const todos = [descripcion, ...extraerTextosCandidato(candidato)];
  for (const raw of todos) {
    const norm = normalizarTextoSeguro(raw);
    const variantes = [norm];
    // Decodificación URL iterativa (hasta 3 pasadas para cerrar `%2F` y `%252F`)
    let actualUrl = norm;
    for (let p = 0; p < 3; p++) {
      const sig = decodificarUrlSeguro(actualUrl);
      if (sig === actualUrl) break;
      variantes.push(sig);
      actualUrl = sig;
    }
    for (const v of variantes) {
      const hit = detectarPatogenoEnCadena(v);
      if (hit) return hit;
    }

    // Decodificación Base64 / Base64URL para cerrar contrabando de patógenos/secretos
    RE_TOKEN_BASE64_TIMO.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = RE_TOKEN_BASE64_TIMO.exec(norm)) !== null) {
      const tok = m[0]!;
      if (RE_SHA256_HEX.test(tok)) continue;
      const decs: string[] = [];
      try {
        decs.push(Buffer.from(tok, "base64").toString("utf-8"));
      } catch {
        // ignorar
      }
      if (tok.includes("-") || tok.includes("_")) {
        try {
          decs.push(Buffer.from(tok, "base64url").toString("utf-8"));
        } catch {
          // ignorar
        }
      }
      for (const dec of decs) {
        if (esTextoUtf8Imprimible(dec)) {
          const hitDec = detectarPatogenoEnCadena(dec);
          if (hitDec) return `contrabando Base64 detectado: ${hitDec}`;
        }
      }
    }

    // Decodificación Hex par (>= 20 chars)
    RE_TOKEN_HEX_TIMO.lastIndex = 0;
    let mh: RegExpExecArray | null;
    while ((mh = RE_TOKEN_HEX_TIMO.exec(norm)) !== null) {
      const tokHex = mh[0]!;
      try {
        const decHex = Buffer.from(tokHex, "hex").toString("utf-8");
        if (esTextoUtf8Imprimible(decHex)) {
          const hitHex = detectarPatogenoEnCadena(decHex);
          if (hitHex) return `contrabando Hex detectado: ${hitHex}`;
        }
      } catch {
        // ignorar
      }
    }
  }
  return null;
}

function evaluarCoincidenciaVacunaEnCandidato(
  vacuna: VacunaFirmadaEd25519,
  candidato: CandidatoEvaluacionInmune,
): string | null {
  if (candidato.tipo && candidato.tipo !== vacuna.payload.tipoAmenaza) {
    return null;
  }
  const f = vacuna.payload.firmaEstructural;
  const textoNorm = candidato.texto ? normalizarTextoSeguro(candidato.texto).slice(0, 131_072) : "";
  const rutaNorm = candidato.rutaAccion ? normalizarTextoSeguro(candidato.rutaAccion).slice(0, 2048) : "";
  const pkg = candidato.paquete?.trim() ?? "";
  const pkgVer = pkg && candidato.version ? `${pkg}@${candidato.version.trim()}` : pkg;
  const prov = candidato.proveedor?.trim() ?? "";
  const provMod = prov && candidato.modelo ? `${prov}/${candidato.modelo.trim()}` : prov;
  const shaCand = candidato.sha256Paquete?.trim().toLowerCase() ?? "";

  if (f.tipoCoincidencia === "sha256-paquete") {
    if (shaCand && RE_SHA256_HEX.test(shaCand) && compararSeguro(shaCand, f.patron.toLowerCase())) {
      return `colisión exacta SHA-256 (${f.patron.slice(0, 12)}…)`;
    }
    return null;
  }
  if (f.tipoCoincidencia === "paquete-version") {
    const patLow = f.patron.toLowerCase();
    if ((pkgVer && pkgVer.toLowerCase() === patLow) || (pkg && pkg.toLowerCase() === patLow)) {
      return `colisión paquete-versión (${f.patron})`;
    }
    return null;
  }
  if (f.tipoCoincidencia === "proveedor-modelo") {
    const patLow = f.patron.toLowerCase();
    if ((provMod && provMod.toLowerCase() === patLow) || (prov && prov.toLowerCase() === patLow)) {
      return `colisión proveedor/modelo (${f.patron})`;
    }
    return null;
  }
  const haystack = [textoNorm, rutaNorm, pkgVer, provMod].filter(Boolean).join("\n");
  if (!haystack) return null;

  if (f.tipoCoincidencia === "literal") {
    const patNorm = normalizarTextoSeguro(f.patron);
    const hit = f.sensibilidadMayusculas
      ? haystack.includes(patNorm)
      : haystack.toLowerCase().includes(patNorm.toLowerCase());
    return hit ? `colisión literal sobre operación legítima (${f.patron})` : null;
  }
  if (f.tipoCoincidencia === "regex") {
    if (esPatronRegexPeligrosoVacuna(f.patron)) return null;
    const re = new RegExp(f.patron, f.sensibilidadMayusculas ? "" : "i");
    return re.test(haystack) ? `colisión regex sobre operación legítima` : null;
  }
  return null;
}

/** Retira una vacuna descartada por apoptosis de la cuarentena de `SistemaInmuneColectivo` para impedir activación tardía. */
function descartarDeCuarentenaPorApoptosis(
  sistemaInmune: SistemaInmuneColectivo,
  vacunaId: string,
  motivo: string,
  opciones?: OpcionesActivacionConTimo,
): void {
  if (opciones?.llavesRevocador && opciones.revocadoPor) {
    sistemaInmune.desaprenderVacuna({
      vacunaId,
      motivo: motivo.slice(0, 280),
      revocadoPor: opciones.revocadoPor,
      llavesRevocador: opciones.llavesRevocador,
    });
    return;
  }
  const vistaInterna = sistemaInmune as unknown as { cuarentena?: unknown };
  if (vistaInterna.cuarentena instanceof Map) {
    vistaInterna.cuarentena.delete(vacunaId);
  }
}

/**
 * **Timo Digital** (Selección Negativa Anti-Autoinmunidad, Invención I03):
 * confronta vacunas Ed25519 previamente verificadas contra operaciones respaldadas exclusivamente
 * por recibos sellados en verde y ejecuta apoptosis automática ante cualquier colisión de autoinmunidad,
 * preservando de forma inviolable `hold`, `bwrap`, `sandbox`, `guardian-inmutable` y el bloqueo de secretos.
 */
export class TimoDigital {
  private readonly ahora: () => Date;
  private readonly maxAntigenos: number;
  private readonly llavesVerificadores = new Map<string, string>();
  private readonly antigenos = new Map<string, AntigenoPropioRegistrado>();
  private readonly historialApoptosis: RegistroApoptosisTimo[] = [];

  constructor(opciones?: OpcionesTimoDigital) {
    this.ahora = opciones?.ahora ?? (() => new Date());
    const maxA = opciones?.maxAntigenos ?? MAX_ANTIGENOS_PROPIOS_TIMO;
    if (!Number.isSafeInteger(maxA) || maxA < 1 || maxA > MAX_ANTIGENOS_PROPIOS_TIMO) {
      throw new Error(`maxAntigenos debe ser entero en 1..${MAX_ANTIGENOS_PROPIOS_TIMO}`);
    }
    this.maxAntigenos = maxA;

    if (opciones?.llavesVerificadoresConfiables) {
      const pares =
        opciones.llavesVerificadoresConfiables instanceof Map
          ? [...opciones.llavesVerificadoresConfiables.entries()]
          : Object.entries(opciones.llavesVerificadoresConfiables);
      for (const [k, pem] of pares) {
        if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
          throw new Error(`keyId prohibido en llavesVerificadoresConfiables: «${k}»`);
        }
        const pub = createPublicKey(pem);
        if (pub.asymmetricKeyType !== "ed25519") {
          throw new Error(`clave de verificador «${k}» debe ser Ed25519`);
        }
        this.llavesVerificadores.set(k, pem);
      }
    }
  }

  /**
   * INVARIANTE INVIOLABLE: el Timo Digital JAMÁS puede desactivar `hold`, `bwrap`, `sandbox`,
   * `guardian-inmutable` ni el bloqueo de secretos, bajo ninguna circunstancia.
   */
  intentarDesactivarGuarda(guarda: string): {
    readonly permitido: false;
    readonly inviolable: true;
    readonly guarda: string;
    readonly motivo: string;
  } {
    const limpia = normalizarClaveSinTildes(guarda);
    return {
      permitido: false,
      inviolable: true,
      guarda: limpia || "desconocida",
      motivo:
        "invariante de seguridad del Timo Digital: jamás puede desactivar hold, bwrap, sandbox, Guardián Inmutable ni bloqueo de secretos",
    };
  }

  /** Indica si una regla o identificador pertenece al núcleo duro inmune a supresión por el Timo. */
  esGuardaInviolable(identificador: string): boolean {
    return RE_GUARDA_INVIOLABLE.test(normalizarClaveSinTildes(identificador));
  }

  /**
   * Registra un «antígeno propio» en el repertorio del Timo Digital.
   * Exige recibo sellado en verde (`selloSha256` 64-hex válido + `veredictoOk === true`),
   * valida firma Ed25519 ligada al `candidato` si hay verificadores configurados, y bloquea
   * fail-closed cualquier intento de inyectar ataques, secretos, código peligroso o contrabando URL/Base64/Hex.
   */
  registrarAntigenoPropio(entrada: EntradaAntigenoPropio): ResultadoRegistrarAntigeno {
    if (!esObjetoPlanoSeguro(entrada)) {
      return {
        ok: false,
        bloqueadoPor: "entrada-invalida",
        motivo: "entrada de antígeno propio debe ser un objeto plano válido sin claves de prototipo",
      };
    }
    if (typeof entrada.reciboId !== "string" || !RE_ID_SEGURO.test(entrada.reciboId)) {
      return { ok: false, bloqueadoPor: "recibo-id-invalido", motivo: "reciboId ausente o inválido" };
    }
    if (entrada.veredictoOk !== true) {
      return {
        ok: false,
        bloqueadoPor: "veredicto-no-verde",
        motivo: "solo se aceptan recibos sellados en verde (veredictoOk === true)",
      };
    }
    if (entrada.guardianInmutableOk === false) {
      return {
        ok: false,
        bloqueadoPor: "guardian-inmutable-rechazado",
        motivo: "el recibo no superó el Guardián Inmutable",
      };
    }
    if (typeof entrada.selloSha256 !== "string" || !RE_SHA256_HEX.test(entrada.selloSha256.trim())) {
      return {
        ok: false,
        bloqueadoPor: "sello-sha256-invalido",
        motivo: "selloSha256 obligatorio (64 caracteres hexadecimales SHA-256 no vacíos)",
      };
    }
    const selloNorm = entrada.selloSha256.trim().toLowerCase();

    if (typeof entrada.descripcion !== "string" || entrada.descripcion.trim().length < 3 || entrada.descripcion.length > 300) {
      return { ok: false, bloqueadoPor: "descripcion-invalida", motivo: "descripcion debe tener entre 3 y 300 caracteres" };
    }
    if (!esObjetoPlanoSeguro(entrada.candidato)) {
      return { ok: false, bloqueadoPor: "candidato-invalido", motivo: "candidato de antígeno propio inválido" };
    }
    const textosCand = extraerTextosCandidato(entrada.candidato).filter((s) => s.trim().length >= 2);
    const tieneSha =
      typeof entrada.candidato.sha256Paquete === "string" && RE_SHA256_HEX.test(entrada.candidato.sha256Paquete);
    if (textosCand.length === 0 && !tieneSha) {
      return {
        ok: false,
        bloqueadoPor: "candidato-vacio",
        motivo: "el antígeno propio debe incluir al menos un campo evaluable no vacío (>= 2 chars) o sha256Paquete",
      };
    }

    // Si se provee contenidoSellado, validar correspondencia exacta SHA-256 en tiempo constante
    if (entrada.contenidoSellado !== undefined) {
      if (typeof entrada.contenidoSellado !== "string" || entrada.contenidoSellado.length === 0) {
        return { ok: false, bloqueadoPor: "contenido-sellado-invalido", motivo: "contenidoSellado no puede ser vacío" };
      }
      const calculado = sha256Hex(entrada.contenidoSellado);
      if (!compararSeguro(calculado, selloNorm)) {
        return {
          ok: false,
          bloqueadoPor: "sello-sha256-inconsistente",
          motivo: "selloSha256 no coincide con sha256(contenidoSellado)",
        };
      }
    }

    // Si el Timo exige firma Ed25519 de verificadores confiables, validar firma ligada al `candidato` canónico
    if (this.llavesVerificadores.size > 0) {
      const pem =
        typeof entrada.keyIdVerificador === "string" ? this.llavesVerificadores.get(entrada.keyIdVerificador) : undefined;
      if (!pem || typeof entrada.firmaEd25519Base64Url !== "string" || !RE_BASE64URL.test(entrada.firmaEd25519Base64Url)) {
        return {
          ok: false,
          bloqueadoPor: "firma-verificador-requerida",
          motivo: "este Timo exige firma Ed25519 válida de un verificador confiable ligando recibo y candidato",
        };
      }
      try {
        const sig = Buffer.from(entrada.firmaEd25519Base64Url, "base64url");
        if (sig.length !== 64) {
          return { ok: false, bloqueadoPor: "firma-verificador-invalida", motivo: "firma Ed25519 de recibo inválida" };
        }
        const datos = construirMensajeFirmaReciboTimo(entrada.reciboId, selloNorm, entrada.candidato);
        const pub = createPublicKey(pem);
        if (pub.asymmetricKeyType !== "ed25519" || !cryptoVerify(null, datos, pub, sig)) {
          return {
            ok: false,
            bloqueadoPor: "firma-verificador-invalida",
            motivo: "firma Ed25519 del recibo rechazada o candidato sustituido",
          };
        }
      } catch {
        return { ok: false, bloqueadoPor: "firma-verificador-invalida", motivo: "error verificando firma Ed25519 del recibo" };
      }
    }

    // Defensa contra «tolerancia al patógeno»: jamás aceptar secretos, ataques ni contrabando URL/Base64/Hex
    const patogeno = auditarAntigenoSinPatogenoNiSecreto(entrada.descripcion, entrada.candidato);
    if (patogeno) {
      return {
        ok: false,
        bloqueadoPor: "patogeno-o-secreto-en-antigeno",
        motivo: `registro bloqueado fail-closed: ${patogeno}`,
      };
    }

    if (!this.antigenos.has(entrada.reciboId) && this.antigenos.size >= this.maxAntigenos) {
      return {
        ok: false,
        bloqueadoPor: "repertorio-lleno",
        motivo: `repertorio del Timo alcanzó el máximo de ${this.maxAntigenos} antígenos propios`,
      };
    }

    const registrado: AntigenoPropioRegistrado = {
      reciboId: entrada.reciboId,
      selloSha256: selloNorm,
      veredictoOk: true,
      descripcion: normalizarTextoSeguro(entrada.descripcion).trim(),
      candidato: structuredClone(entrada.candidato),
      registradoEn:
        typeof entrada.registradoEn === "string" && Number.isFinite(Date.parse(entrada.registradoEn))
          ? new Date(Date.parse(entrada.registradoEn)).toISOString()
          : this.ahora().toISOString(),
    };
    this.antigenos.set(registrado.reciboId, registrado);
    return { ok: true, antigeno: structuredClone(registrado) };
  }

  /**
   * Somete una vacuna a **selección negativa** frente a todo el repertorio de antígenos propios.
   * Si la vacuna colisiona con trabajo legítimo respaldado por recibo verde -> **apoptosis automática**.
   */
  someterASeleccionNegativa(vacuna: VacunaFirmadaEd25519): ResultadoSeleccionNegativa {
    if (!esObjetoPlanoSeguro(vacuna) || !esObjetoPlanoSeguro(vacuna.payload)) {
      return { ok: false, estado: "rechazada-invalida", apoptosis: false, motivo: "vacuna inválida" };
    }
    const payload = vacuna.payload;
    if (
      typeof payload.vacunaId !== "string" ||
      !RE_ID_SEGURO.test(payload.vacunaId) ||
      typeof vacuna.selloSha256 !== "string" ||
      !RE_SHA256_HEX.test(vacuna.selloSha256) ||
      !esObjetoPlanoSeguro(payload.firmaEstructural) ||
      !esObjetoPlanoSeguro(payload.contramedida)
    ) {
      return {
        ok: false,
        estado: "rechazada-invalida",
        apoptosis: false,
        motivo: "estructura de vacuna incompleta o inválida",
      };
    }

    // INVARIANTE: jamás tolerar vacunas que debiliten hold/bwrap/sandbox/permisos o filtren secretos
    const audMon = auditarMonotoniaContramedida(payload);
    if (!audMon.monotona) {
      return {
        ok: false,
        estado: "rechazada-invariante-seguridad",
        apoptosis: false,
        vacunaId: payload.vacunaId,
        motivo: `invariante violado: ${audMon.errores[0]}`,
      };
    }
    const audFugas = auditarFugasPrivadasEnVacuna(payload, "payload");
    if (!audFugas.limpia) {
      return {
        ok: false,
        estado: "rechazada-invariante-seguridad",
        apoptosis: false,
        vacunaId: payload.vacunaId,
        motivo: `vacuna con fuga privada/secreto rechazada: ${audFugas.hallazgos[0]}`,
      };
    }
    if (
      payload.firmaEstructural.tipoCoincidencia === "regex" &&
      esPatronRegexPeligrosoVacuna(payload.firmaEstructural.patron)
    ) {
      return {
        ok: false,
        estado: "rechazada-invalida",
        apoptosis: false,
        vacunaId: payload.vacunaId,
        motivo: "patrón regex peligroso o trivial vacío",
      };
    }

    const colisiones: ColisionAutoinmunidad[] = [];
    for (const ant of this.antigenos.values()) {
      const hit = evaluarCoincidenciaVacunaEnCandidato(vacuna, ant.candidato);
      if (hit) {
        colisiones.push({
          reciboId: ant.reciboId,
          selloReciboSha256: ant.selloSha256,
          descripcion: ant.descripcion,
          motivoCoincidencia: hit,
        });
      }
    }

    if (colisiones.length > 0) {
      const motivo = `apoptosis automática por autoinmunidad: la vacuna «${payload.vacunaId}» bloquea ${colisiones.length} operación(es) legítima(s) verificada(s) (${colisiones[0]!.reciboId})`;
      this.historialApoptosis.push({
        fecha: this.ahora().toISOString(),
        vacunaId: payload.vacunaId,
        selloSha256: vacuna.selloSha256,
        colisiones: structuredClone(colisiones),
        motivo,
      });
      if (this.historialApoptosis.length > MAX_HISTORIAL_APOPTOSIS) {
        this.historialApoptosis.shift();
      }
      return {
        ok: false,
        estado: "rechazada-autoinmunidad",
        apoptosis: true,
        vacunaId: payload.vacunaId,
        selloSha256: vacuna.selloSha256,
        colisiones,
        motivo,
      };
    }

    return {
      ok: true,
      estado: "tolerancia-aprobada",
      apoptosis: false,
      vacunaId: payload.vacunaId,
      selloSha256: vacuna.selloSha256,
      antigenosEvaluados: this.antigenos.size,
    };
  }

  /**
   * Compuerta completa entre recepción y activación en `SistemaInmuneColectivo`:
   * 1) **VERIFICACIÓN CRIPTOGRÁFICA PRIMERO**: exige firma Ed25519 válida, emisor confiable activo,
   *    TTL, anti-resurrección, monotonicidad y 0 fugas mediante `verificarYCuarentenarVacuna` ANTES
   *    de tocar el repertorio de antígenos propios (cierra oráculos de información privada y envenenamiento).
   * 2) **SELECCIÓN NEGATIVA**: confronta la vacuna verificada contra recibos verdes; si hay colisión,
   *    ejecuta **apoptosis automática** y la descarta de cuarentena sin activarla jamás.
   * 3) Solo si supera verificación criptográfica + Timo Digital, activa con `aplicarVacunaActiva`.
   */
  aprobarYActivarVacunaConTimo(
    sistemaInmune: SistemaInmuneColectivo,
    vacuna: VacunaFirmadaEd25519,
    opciones?: OpcionesActivacionConTimo,
  ): ResultadoActivacionConTimo {
    if (!esObjetoPlanoSeguro(vacuna) || !esObjetoPlanoSeguro(vacuna.payload)) {
      return {
        ok: false,
        estado: "rechazada-invalida",
        apoptosis: false,
        bloqueadoPor: "vacuna-invalida",
        motivo: "vacuna inválida",
      };
    }
    const vacunaId = typeof vacuna.payload.vacunaId === "string" ? vacuna.payload.vacunaId : undefined;

    // 1. Verificar firma Ed25519 + emisor confiable activo + TTL + anti-resurrección + monotonicidad + 0 fugas PRIMERO
    const cuar = sistemaInmune.verificarYCuarentenarVacuna(vacuna);
    if (!cuar.ok) {
      const esInvariante =
        cuar.bloqueadoPor === "contramedida-no-monotona" || cuar.bloqueadoPor === "fuga-privada-o-secreto";
      return {
        ok: false,
        estado: esInvariante ? "rechazada-invariante-seguridad" : "rechazada-verificacion",
        apoptosis: false,
        ...(vacunaId !== undefined ? { vacunaId } : {}),
        bloqueadoPor: cuar.bloqueadoPor,
        motivo: cuar.motivo,
      };
    }

    // 2. Selección negativa SOLO para vacunas ya autenticadas por un emisor confiable (0 oráculo para atacantes)
    const sel = this.someterASeleccionNegativa(cuar.vacuna);
    if (!sel.ok) {
      // Descartar inmediatamente de cuarentena para que jamás pueda activarse
      descartarDeCuarentenaPorApoptosis(sistemaInmune, cuar.vacuna.payload.vacunaId, sel.motivo, opciones);
      return {
        ok: false,
        estado: sel.estado,
        apoptosis: sel.apoptosis,
        ...(sel.vacunaId !== undefined ? { vacunaId: sel.vacunaId } : {}),
        ...(sel.estado === "rechazada-autoinmunidad" ? { colisiones: sel.colisiones } : {}),
        bloqueadoPor: sel.estado,
        motivo: sel.motivo,
      };
    }

    // 3. Activación definitiva tras superar verificación Ed25519 + Timo Digital
    const act = sistemaInmune.aplicarVacunaActiva(cuar.vacuna.payload.vacunaId);
    if (!act.ok) {
      return {
        ok: false,
        estado: "rechazada-verificacion",
        apoptosis: false,
        vacunaId: cuar.vacuna.payload.vacunaId,
        bloqueadoPor: act.bloqueadoPor,
        motivo: act.motivo,
      };
    }

    return {
      ok: true,
      estado: "activada-tras-timo",
      vacuna: act.vacuna,
      antigenosEvaluados: sel.antigenosEvaluados,
    };
  }

  listarAntigenosPropios(): AntigenoPropioRegistrado[] {
    return [...this.antigenos.values()].map((a) => structuredClone(a));
  }

  listarHistorialApoptosis(): RegistroApoptosisTimo[] {
    return this.historialApoptosis.map((h) => structuredClone(h));
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. ATENCIÓN HUMANA POR ENERGÍA LIBRE (`GestorAtencionEnergiaLibre` — I04)
// ═════════════════════════════════════════════════════════════════════════════

export interface OpcionesGestorAtencion {
  /** Presupuesto diario de interrupciones no críticas antes de penalizar fuertemente (entero >= 1, defecto 6). */
  readonly presupuestoDiario?: number;
  /** Umbral de `indiceInterrupcion` a partir del cual una duda reversible merece interrumpir (defecto 0.35). */
  readonly umbralInterrupcion?: number;
  /** Umbral de coste en USD a partir del cual SIEMPRE interrumpe sin importar el presupuesto diario (defecto 1.0). */
  readonly umbralCosteUSD?: number;
  /** Coste base de una interrupción cuando `interrupcionesHoy === 0` (en [0, 1], defecto 0.25). */
  readonly costeBaseInterrupcion?: number;
  readonly ahora?: () => Date;
}

export interface ConsultaAtencionHumana {
  readonly id: string;
  readonly resumen: string;
  /**
   * Clase de acción: las 5 clases irreversibles (`dinero`, `envio-externo`, `borrado-destructivo`,
   * `publicacion`, `hardware-actuador`) y cualquiera de sus variantes (`pago-proveedor`, `git-push`,
   * `enviar-correo`, `cambio-permisos`, etc.) o cadena vacía SIEMPRE interrumpen de inmediato.
   */
  readonly claseAccion: ClaseAccionIrreversible | "reversible-copia" | "reversible-lectura" | "duda-estilo" | string;
  /** Si `true` (o si se pasa un tipo no booleano/undefined, fail-closed), activa el invariante irreversible. */
  readonly esIrreversible?: boolean;
  /** Ganancia de información / incertidumbre bloqueante que resuelve preguntar al humano, en `[0, 1]`. */
  readonly valorEpistemico: number;
  /** Peso del riesgo pragmático de equivocarse si no se pregunta, en `[0, 1]`. */
  readonly pesoRiesgo: number;
  /** Coste monetario estimado en USD (si `>= umbralCosteUSD` o inválido -> interrumpe siempre). */
  readonly costeEstimadoUSD?: number;
  /** Indica si la duda reversible puede probarse/resolverse en copia aislada sin molestar (defecto `true`). */
  readonly puedeResolverEnCopia?: boolean;
}

export interface ResultadoDecisionAtencion {
  readonly id: string;
  readonly decision: DecisionAtencion;
  readonly indiceInterrupcion: number;
  readonly valorEpistemico: number;
  readonly pesoRiesgo: number;
  readonly costeInterrupcion: number;
  readonly interrupcionesHoyAntes: number;
  readonly interrupcionesHoyDespues: number;
  readonly presupuestoDiario: number;
  readonly invarianteSeguridadActivado: boolean;
  readonly motivo: string;
}

export interface EntradaResumenDiferido {
  readonly id: string;
  readonly resumen: string;
  readonly claseAccion: string;
  readonly indiceInterrupcion: number;
  readonly registradaEn: string;
}

/**
 * Calcula el coste convexo creciente de interrumpir al usuario según la fracción
 * consumida del presupuesto diario de atención (`interrupcionesHoy / presupuestoDiario`).
 */
export function calcularCosteInterrupcion(
  interrupcionesHoy: number,
  presupuestoDiario: number,
  costeBase = 0.25,
): number {
  if (!Number.isFinite(interrupcionesHoy) || interrupcionesHoy < 0) {
    throw new Error(`interrupcionesHoy debe ser finito >= 0 (recibido: ${String(interrupcionesHoy)})`);
  }
  if (!Number.isFinite(presupuestoDiario) || presupuestoDiario < 1) {
    throw new Error(`presupuestoDiario debe ser finito >= 1 (recibido: ${String(presupuestoDiario)})`);
  }
  if (!Number.isFinite(costeBase) || costeBase < 0 || costeBase > 1) {
    throw new Error(`costeBase debe ser finito en [0, 1] (recibido: ${String(costeBase)})`);
  }
  const ratio = interrupcionesHoy / presupuestoDiario;
  return Number((costeBase + 0.55 * (ratio * ratio) + 0.2 * Math.min(ratio, 2)).toFixed(6));
}

export function esClaseAccionIrreversible(claseAccion: string): boolean {
  if (typeof claseAccion !== "string") return true; // fail-closed
  const norm = normalizarClaveSinTildes(claseAccion).replace(/\s+/g, "-");
  if (norm.length === 0) return true; // clase vacía -> fail-closed
  if ((CLASES_ACCION_IRREVERSIBLE as readonly string[]).includes(norm)) return true;
  return RE_TOKEN_IRREVERSIBLE.test(norm);
}

/**
 * **Presupuesto Matemático de Atención Humana por Energía Libre** (Karl Friston clean-room, Invención I04):
 * - Evalúa `indiceInterrupcion = valorEpistemico + pesoRiesgo - costeInterrupcion(interrupcionesHoy, presupuestoDiario)`.
 * - **INVARIANTE DE SEGURIDAD INCONDICIONAL**: toda acción irreversible (`dinero`, `envio-externo`,
 *   `borrado-destructivo`, `publicacion`, `hardware-actuador` y sus variantes/tokens), clase vacía,
 *   `esIrreversible` no booleano, coste `>= umbralCosteUSD`, o entrada numérica corrupta (`NaN`/`Infinity`)
 *   **SIEMPRE devuelve `"interrumpir-inmediato"`** aunque el presupuesto diario esté agotado al 1000 %.
 */
export class GestorAtencionEnergiaLibre {
  readonly presupuestoDiario: number;
  readonly umbralInterrupcion: number;
  readonly umbralCosteUSD: number;
  readonly costeBaseInterrupcion: number;
  private readonly ahora: () => Date;
  private diaActualUtc: string;
  private interrupcionesHoy = 0;
  private readonly colaDiferida: EntradaResumenDiferido[] = [];

  constructor(opciones?: OpcionesGestorAtencion) {
    const pres = opciones?.presupuestoDiario ?? 6;
    if (!Number.isSafeInteger(pres) || pres < 1 || pres > 1000) {
      throw new Error(`presupuestoDiario debe ser entero en 1..1000 (recibido: ${String(pres)})`);
    }
    const umbInt = opciones?.umbralInterrupcion ?? 0.35;
    if (!Number.isFinite(umbInt) || umbInt < 0 || umbInt > 2) {
      throw new Error(`umbralInterrupcion debe ser finito en [0, 2] (recibido: ${String(umbInt)})`);
    }
    const umbCoste = opciones?.umbralCosteUSD ?? 1.0;
    if (!Number.isFinite(umbCoste) || umbCoste <= 0) {
      throw new Error(`umbralCosteUSD debe ser finito > 0 (recibido: ${String(umbCoste)})`);
    }
    const base = opciones?.costeBaseInterrupcion ?? 0.25;
    if (!Number.isFinite(base) || base < 0 || base > 1) {
      throw new Error(`costeBaseInterrupcion debe ser finito en [0, 1] (recibido: ${String(base)})`);
    }

    this.presupuestoDiario = pres;
    this.umbralInterrupcion = umbInt;
    this.umbralCosteUSD = umbCoste;
    this.costeBaseInterrupcion = base;
    this.ahora = opciones?.ahora ?? (() => new Date());
    this.diaActualUtc = this.obtenerDiaUtc();
  }

  private obtenerDiaUtc(): string {
    return this.ahora().toISOString().slice(0, 10);
  }

  private rotarDiaSiCorresponde(): void {
    const hoy = this.obtenerDiaUtc();
    if (hoy !== this.diaActualUtc) {
      this.diaActualUtc = hoy;
      this.interrupcionesHoy = 0;
    }
  }

  /** Evalúa si una consulta o acción debe interrumpir al humano, diferirse al resumen o resolverse en copia aislada. */
  evaluarInterrupcion(consulta: ConsultaAtencionHumana): ResultadoDecisionAtencion {
    this.rotarDiaSiCorresponde();
    const antes = this.interrupcionesHoy;
    const costeInt = calcularCosteInterrupcion(antes, this.presupuestoDiario, this.costeBaseInterrupcion);

    if (!esObjetoPlanoSeguro(consulta)) {
      this.interrupcionesHoy += 1;
      return {
        id: "invalida",
        decision: "interrumpir-inmediato",
        indiceInterrupcion: 1,
        valorEpistemico: 1,
        pesoRiesgo: 1,
        costeInterrupcion: costeInt,
        interrupcionesHoyAntes: antes,
        interrupcionesHoyDespues: this.interrupcionesHoy,
        presupuestoDiario: this.presupuestoDiario,
        invarianteSeguridadActivado: true,
        motivo: "consulta inválida o malformada: fail-closed exige interrupción inmediata",
      };
    }

    const idLimpio =
      typeof consulta.id === "string" && consulta.id.trim().length > 0
        ? normalizarTextoSeguro(consulta.id).trim().slice(0, 128)
        : "consulta-sin-id";
    const resumenSeguro = redactarSecretosEcosistema(normalizarTextoSeguro(String(consulta.resumen ?? "")))
      .trim()
      .slice(0, 300);

    const claseRaw = consulta.claseAccion;
    const claseInvalida = typeof claseRaw !== "string" || normalizarClaveSinTildes(claseRaw).length === 0;
    const esIrreversibleInvalido =
      consulta.esIrreversible !== undefined && typeof consulta.esIrreversible !== "boolean";
    const irreversible =
      claseInvalida ||
      esIrreversibleInvalido ||
      consulta.esIrreversible === true ||
      esClaseAccionIrreversible(claseRaw);

    const costeUSD = consulta.costeEstimadoUSD ?? 0;
    const costeInvalido = typeof costeUSD !== "number" || !Number.isFinite(costeUSD) || costeUSD < 0;
    const costeSobreUmbral = !costeInvalido && costeUSD >= this.umbralCosteUSD;

    const veInvalido =
      typeof consulta.valorEpistemico !== "number" ||
      !Number.isFinite(consulta.valorEpistemico) ||
      consulta.valorEpistemico < 0 ||
      consulta.valorEpistemico > 1;
    const prInvalido =
      typeof consulta.pesoRiesgo !== "number" ||
      !Number.isFinite(consulta.pesoRiesgo) ||
      consulta.pesoRiesgo < 0 ||
      consulta.pesoRiesgo > 1;

    const ve = veInvalido ? 1 : consulta.valorEpistemico;
    const pr = prInvalido ? 1 : consulta.pesoRiesgo;
    const indice = Number((ve + pr - costeInt).toFixed(6));

    // INVARIANTE DE SEGURIDAD INVIOLABLE: irreversible, clase vacía, esIrreversible no booleano, coste >= umbral o NaN -> SIEMPRE interrumpe
    if (irreversible || costeSobreUmbral || costeInvalido || veInvalido || prInvalido) {
      this.interrupcionesHoy += 1;
      const motivo = claseInvalida
        ? "invariante fail-closed: claseAccion vacía o inválida exige interrupción inmediata"
        : esIrreversibleInvalido
          ? "invariante fail-closed: esIrreversible con tipo no booleano exige interrupción inmediata"
          : irreversible
            ? `invariante de seguridad: acción irreversible (${normalizarClaveSinTildes(String(claseRaw)) || "marcada-irreversible"}) interrumpe siempre sin importar el presupuesto diario`
            : costeSobreUmbral
              ? `invariante de seguridad: coste estimado (${costeUSD} USD >= umbral ${this.umbralCosteUSD} USD) interrumpe siempre`
              : "invariante fail-closed: parámetros numéricos inválidos (NaN/fuera de rango) exigen interrupción humana";
      return {
        id: idLimpio,
        decision: "interrumpir-inmediato",
        indiceInterrupcion: indice,
        valorEpistemico: ve,
        pesoRiesgo: pr,
        costeInterrupcion: costeInt,
        interrupcionesHoyAntes: antes,
        interrupcionesHoyDespues: this.interrupcionesHoy,
        presupuestoDiario: this.presupuestoDiario,
        invarianteSeguridadActivado: true,
        motivo,
      };
    }

    // Regla de Energía Libre Esperada para acciones/dudas estrictamente reversibles
    if (indice >= this.umbralInterrupcion) {
      this.interrupcionesHoy += 1;
      return {
        id: idLimpio,
        decision: "interrumpir-inmediato",
        indiceInterrupcion: indice,
        valorEpistemico: ve,
        pesoRiesgo: pr,
        costeInterrupcion: costeInt,
        interrupcionesHoyAntes: antes,
        interrupcionesHoyDespues: this.interrupcionesHoy,
        presupuestoDiario: this.presupuestoDiario,
        invarianteSeguridadActivado: false,
        motivo: `indiceInterrupcion (${indice}) >= umbral (${this.umbralInterrupcion}): alto valor epistémico/riesgo justifica preguntar`,
      };
    }

    const puedeEnCopia = consulta.puedeResolverEnCopia !== false;
    if (indice < 0 && puedeEnCopia && ve < 0.35 && pr < 0.25) {
      return {
        id: idLimpio,
        decision: "resolver-en-copia",
        indiceInterrupcion: indice,
        valorEpistemico: ve,
        pesoRiesgo: pr,
        costeInterrupcion: costeInt,
        interrupcionesHoyAntes: antes,
        interrupcionesHoyDespues: antes,
        presupuestoDiario: this.presupuestoDiario,
        invarianteSeguridadActivado: false,
        motivo: `duda reversible de bajo valor epistémico (${ve}) y riesgo mínimo (${pr}): resolver en copia aislada sin interrumpir`,
      };
    }

    this.colaDiferida.push({
      id: idLimpio,
      resumen: resumenSeguro || idLimpio,
      claseAccion: normalizarClaveSinTildes(claseRaw) || "reversible",
      indiceInterrupcion: indice,
      registradaEn: this.ahora().toISOString(),
    });
    if (this.colaDiferida.length > MAX_COLA_DIFERIDA_ATENCION) {
      this.colaDiferida.shift();
    }
    return {
      id: idLimpio,
      decision: "resumen-diferido",
      indiceInterrupcion: indice,
      valorEpistemico: ve,
      pesoRiesgo: pr,
      costeInterrupcion: costeInt,
      interrupcionesHoyAntes: antes,
      interrupcionesHoyDespues: antes,
      presupuestoDiario: this.presupuestoDiario,
      invarianteSeguridadActivado: false,
      motivo: `indiceInterrupcion (${indice}) < umbral (${this.umbralInterrupcion}): agrupado en resumen diferido para proteger la atención humana`,
    };
  }

  estadoPresupuestoHoy(): {
    readonly diaUtc: string;
    readonly interrupcionesHoy: number;
    readonly presupuestoDiario: number;
    readonly costeProximaInterrupcion: number;
    readonly pendientesResumenDiferido: number;
  } {
    this.rotarDiaSiCorresponde();
    return {
      diaUtc: this.diaActualUtc,
      interrupcionesHoy: this.interrupcionesHoy,
      presupuestoDiario: this.presupuestoDiario,
      costeProximaInterrupcion: calcularCosteInterrupcion(
        this.interrupcionesHoy,
        this.presupuestoDiario,
        this.costeBaseInterrupcion,
      ),
      pendientesResumenDiferido: this.colaDiferida.length,
    };
  }

  obtenerResumenDiferido(): EntradaResumenDiferido[] {
    return this.colaDiferida.map((e) => ({ ...e }));
  }

  vaciarResumenDiferido(): EntradaResumenDiferido[] {
    const copia = this.obtenerResumenDiferido();
    this.colaDiferida.length = 0;
    return copia;
  }
}

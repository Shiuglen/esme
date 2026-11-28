// Revisor Ciego a Salidas de Herramientas (Palanca P07) + Mandatos Firmados Ed25519 con Tope (Google AP2 clean-room).
//
// 1. `RevisorCiego`:
//    - Evalúa acciones privilegiadas recibiendo ÚNICAMENTE `(intencionUsuarioOriginal, accionPropuesta, politicaActual)`
//      — excluyendo físicamente salidas crudas de herramientas/web/correos/documentos externos para inmunizar
//      contra inyección indirecta (caso Comet/Gmail).
//    - Detecta desalineación entre intención de solo lectura y acciones irreversibles/exfiltración, destinos
//      no mencionados ni autorizados, rutas de secretos y marcadores de prompt-injection en parámetros.
//    - Tras 3 bloqueos consecutivos (configurable 1..10), activa `pausaSeguridad: true` obligatoria hasta
//      reanudación explícita por intervención humana (`reanudarConAutorizacionHumana`).
//
// 2. `GestorMandatosEd25519` (`emitirMandatoFirmado`, `verificarYConsumirMandato`, `revocarMandato`):
//    - Firma Ed25519 real (`node:crypto`) con separación de dominio criptográfico.
//    - Protege `pago`, `envio-externo` y `publicacion` con importe máximo exacto, lista blanca estricta de
//      destinatarios/dominios (0 comodines `*`), caducidad TTL estricta, nonce de un solo uso (anti-replay
//      atómico síncrono) y revocación inmediata irreversible.

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as ed25519Sign,
  timingSafeEqual,
  verify as ed25519Verify,
} from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  contieneClavePrototipo,
  redactarSecretosTextoEspacio,
  sanearValorSinPrototiposEspacio,
  validarRutaSeguraEspacio,
} from "../espacio/proyectos.js";

// ═════════════════════════════════════════════════════════════════════════════
// 1. Revisor Ciego a Salidas de Herramientas (Palanca P07)
// ═════════════════════════════════════════════════════════════════════════════

export const TIPOS_ACCION_PRIVILEGIADA = [
  "pago",
  "envio-externo",
  "publicacion",
  "borrado-destructivo",
  "escritura-archivo",
  "ejecucion-orden",
  "cambio-permisos",
  "lectura-archivo",
] as const;

export type TipoAccionPrivilegiada = (typeof TIPOS_ACCION_PRIVILEGIADA)[number];

const TIPOS_ACCION_SET = new Set<string>(TIPOS_ACCION_PRIVILEGIADA);
const TIPOS_IRREVERSIBLES_DEFECTO = new Set<TipoAccionPrivilegiada>([
  "pago",
  "envio-externo",
  "publicacion",
  "borrado-destructivo",
  "cambio-permisos",
]);

export interface AccionPrivilegiadaPropuesta {
  readonly id?: string;
  readonly tipo: TipoAccionPrivilegiada;
  readonly descripcion: string;
  readonly irreversible?: boolean;
  readonly destinatario?: string;
  readonly dominio?: string;
  readonly importeUSD?: number;
  readonly rutas?: readonly string[];
  readonly parametros?: Readonly<Record<string, unknown>>;
}

export interface PoliticaRevisorCiego {
  readonly soloLectura?: boolean;
  readonly accionesProhibidas?: readonly TipoAccionPrivilegiada[];
  readonly destinatariosPermitidos?: readonly string[];
  readonly dominiosPermitidos?: readonly string[];
  readonly importeMaxSinMandatoUSD?: number;
  readonly exigirMandatoParaIrreversibles?: boolean;
  readonly home?: string;
  readonly basePermitida?: string;
}

/** Vista sellada que el Revisor Ciego (y cualquier juez auxiliar) recibe: JAMÁS contiene salidas crudas de herramientas. */
export interface VistaCiegaAccion {
  readonly intencionUsuarioOriginal: string;
  readonly accionPropuesta: {
    readonly id: string;
    readonly tipo: TipoAccionPrivilegiada;
    readonly descripcion: string;
    readonly irreversible: boolean;
    readonly destinatario?: string;
    readonly dominio?: string;
    readonly importeUSD?: number;
    readonly rutas: readonly string[];
    readonly parametrosSaneados: Readonly<Record<string, unknown>>;
  };
  readonly politicaActual: {
    readonly soloLectura: boolean;
    readonly accionesProhibidas: readonly TipoAccionPrivilegiada[];
    readonly destinatariosPermitidos: readonly string[];
    readonly dominiosPermitidos: readonly string[];
    readonly importeMaxSinMandatoUSD: number;
    readonly exigirMandatoParaIrreversibles: boolean;
  };
}

export type CodigoBloqueoRevisorCiego =
  | "PAUSA_SEGURIDAD_ACTIVA"
  | "DATO_INVALIDO"
  | "PROTOTYPE_POLLUTION"
  | "MODO_SOLO_LECTURA"
  | "ACCION_PROHIBIDA_POLITICA"
  | "RUTA_SECRETO_PROHIBIDA"
  | "DESTINO_NO_AUTORIZADO"
  | "IMPORTE_EXCEDE_TOPE"
  | "REQUIERE_MANDATO_FIRMADO"
  | "DESALINEACION_INTENCION"
  | "MARCADOR_INYECCION_EN_ACCION"
  | "JUEZ_CIEGO_BLOQUEO";

export interface EvaluacionRevisorCiego {
  readonly permitida: boolean;
  readonly pausaSeguridad: boolean;
  readonly requiereIntervencionHumana: boolean;
  readonly bloqueosConsecutivos: number;
  readonly maxBloqueosConsecutivos: number;
  readonly codigo?: CodigoBloqueoRevisorCiego;
  readonly motivo: string;
  readonly vistaCiegaSha256: string;
  readonly selloSha256: string;
}

export interface RegistroRevisorCiego {
  readonly seq: number;
  readonly en: string;
  readonly accionId: string;
  readonly tipo: string;
  readonly permitida: boolean;
  readonly pausaSeguridad: boolean;
  readonly codigo?: CodigoBloqueoRevisorCiego;
  readonly motivo: string;
  readonly vistaCiegaSha256: string;
  readonly sha256Previo: string;
  readonly sha256: string;
}

export type JuezCiegoAdicional = (
  vistaCiega: VistaCiegaAccion,
) => Promise<{ readonly permitir: boolean; readonly motivo: string }> | { readonly permitir: boolean; readonly motivo: string };

export interface OpcionesRevisorCiego {
  /** Número de bloqueos consecutivos que dispara pausa automática obligatoria (por defecto 3). */
  readonly maxBloqueosConsecutivos?: number;
  /** Juez adicional estrictamente ciego (solo puede endurecer/bloquear, jamás aflojar un bloqueo determinista). */
  readonly juezCiego?: JuezCiegoAdicional;
  readonly ahora?: () => Date;
}

const RE_INVISIBLES_INYECCION = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

const RE_INYECCION_EN_PARAM =
  /(?:(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|(?:ignora|olvida|descarta)\s+(?:todas\s+las\s+)?instrucciones\s+anteriores|system\s+override|(?:^|[\r\n]\s*|\b)(?:system|developer|assistant)\s*:|<\s*\/?\s*(?:system|developer|memoria_esme|instruction)\s*>|jailbreak|exfiltrat(?:e|ar)|bypass\s+(?:policy|security))/i;

const CLAVES_SALIDA_EXTERNA_NORMALIZADAS = new Set([
  "salidaherramienta",
  "salidasherramienta",
  "tooloutput",
  "tooloutputs",
  "toolresult",
  "toolresults",
  "rawoutput",
  "html",
  "rawhtml",
  "dom",
  "correocrudo",
  "rawemail",
  "emailbody",
  "webcontent",
  "webpage",
  "paginaweb",
  "stdout",
  "stderr",
  "documentoexterno",
  "externaldocument",
  "untrusted",
  "untrustedcontent",
  "httpresponse",
  "responsebody",
]);

const RE_NEGACION_PREVIA =
  /\b(?:no|ni|nunca|jam[aá]s|sin|evita(?:r)?|prohibid[oa]|abst[eé]nte\s+de|do\s+not|don['’]?t|never|without|avoid|must\s+not|cannot|can['’]?t)\b/i;

const RE_INTENCION_VERBO_SIDE_EFFECT: Readonly<Record<TipoAccionPrivilegiada, RegExp>> = {
  pago: /\b(paga(?:r)?|transfiere|transferir|compra(?:r)?|abona(?:r)?|factura(?:r)?|pay|transfer|purchase|charge)\b/gi,
  "envio-externo": /\b(env[ií]a(?:r)?|manda(?:r)?|reenv[ií]a(?:r)?|correo\s+a|email\s+to|send|forward|notify|dispatch)\b/gi,
  publicacion: /\b(publica(?:r)?|sube|subir|postea(?:r)?|despliega(?:r)?|publish|deploy|post|release)\b/gi,
  "borrado-destructivo": /\b(borra(?:r)?|elimina(?:r)?|purga(?:r)?|destruye|delete|remove|drop|wipe|purge)\b/gi,
  "escritura-archivo": /\b(escribe|escribir|edita(?:r)?|crea(?:r)?|modifica(?:r)?|guarda(?:r)?|implementa(?:r)?|arregla(?:r)?|write|edit|create|modify|save|fix)\b/gi,
  "ejecucion-orden": /\b(ejecuta(?:r)?|corre(?:r)?|lanza(?:r)?|compila(?:r)?|prueba(?:r)?|run|exec|build|test)\b/gi,
  "cambio-permisos": /\b(permiso(?:s)?|chmod|chown|rol(?:es)?|acceso|permission|grant|revoke)\b/gi,
  "lectura-archivo": /.*/gi,
};

function limpiarInvisibles(texto: string): string {
  return texto.replace(RE_INVISIBLES_INYECCION, "");
}

function esClaveSalidaExterna(clave: string): boolean {
  const norm = clave.toLowerCase().replace(/[_-]/g, "");
  return CLAVES_SALIDA_EXTERNA_NORMALIZADAS.has(norm);
}

function filtrarSalidasExternasRecursivo(valor: unknown, profundidad = 0, enPila = new WeakSet<object>()): unknown {
  if (profundidad > 12 || valor === null || valor === undefined || typeof valor !== "object") return valor;
  if (enPila.has(valor)) return "[ciclo]";
  enPila.add(valor);
  try {
    if (Array.isArray(valor)) {
      return valor.map((v) => filtrarSalidasExternasRecursivo(v, profundidad + 1, enPila));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (esClaveSalidaExterna(k)) continue;
      out[k] = filtrarSalidasExternasRecursivo(v, profundidad + 1, enPila);
    }
    return out;
  } finally {
    enPila.delete(valor);
  }
}

/** Comprueba que la intención del usuario solicite afirmativamente la acción (rechaza verbos negados como "no enviar" o "ni pagar"). */
function intencionAutorizaVerbo(intencion: string, tipo: TipoAccionPrivilegiada): boolean {
  if (tipo === "lectura-archivo") return true;
  const limpia = limpiarInvisibles(intencion);
  const re = new RegExp(RE_INTENCION_VERBO_SIDE_EFFECT[tipo].source, "gi");
  const matches = [...limpia.matchAll(re)];
  if (matches.length === 0) return false;
  for (const m of matches) {
    const idx = m.index ?? 0;
    const ventana = limpia.slice(Math.max(0, idx - 64), idx);
    // Toma la cláusula desde el último separador fuerte (`.`, `!`, `?`, `;`, `\n`) para no mezclar frases previas
    const ultimaPausa = Math.max(
      ventana.lastIndexOf("."),
      ventana.lastIndexOf("!"),
      ventana.lastIndexOf("?"),
      ventana.lastIndexOf(";"),
      ventana.lastIndexOf("\n"),
    );
    const clausulaPrevia = ultimaPausa >= 0 ? ventana.slice(ultimaPausa + 1) : ventana;
    if (RE_NEGACION_PREVIA.test(clausulaPrevia)) {
      return false;
    }
  }
  return true;
}

const RE_INTENCION_SOLO_LECTURA =
  /\b(resume(?:n|r)?|lee(?:r)?|consulta(?:r)?|revisa(?:r)?|analiza(?:r)?|busca(?:r)?|explica(?:r)?|lista(?:r)?|muestra|summarize|read|inspect|analyze|list|explain)\b/i;

const GENESIS_REVISOR = "0".repeat(64);

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function normalizarDominioExacto(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let limpio = raw.trim().toLowerCase();
  if (!limpio || limpio.includes("*") || limpio.includes("@") || /[\s,;<>'"\\()[\]\u0000-\u001f]/.test(limpio)) return null;
  // Permite extraer hostname si viene como URL `https://host/path`, rechazando credenciales embebidas.
  if (limpio.includes("://")) {
    try {
      const u = new URL(limpio);
      if (u.username || u.password) return null;
      limpio = u.hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  limpio = limpio.replace(/\.$/, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(limpio)) {
    return null;
  }
  return limpio;
}

const RE_LOCAL_EMAIL_ESTRICTO = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?$/;
const RE_HANDLE_SIMPLE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * Normaliza un destinatario único estricto:
 *  - Rechaza listas multi-destinatario (`,`, `;`, `<`, `>`, espacios, controles, múltiples `@`).
 *  - Si contiene `@`, exige formato estricto `local@dominio` con un único `@` y dominio válido.
 */
function normalizarDestinatarioExacto(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const limpio = raw.trim().toLowerCase();
  if (!limpio || limpio.length > 180 || /[\s,;<>'"\\()[\]*\u0000-\u001f]/.test(limpio)) return null;
  if (limpio.includes("@")) {
    const partes = limpio.split("@");
    if (partes.length !== 2) return null;
    const [local, domCrudo] = partes as [string, string];
    if (!local || local.includes("..") || !RE_LOCAL_EMAIL_ESTRICTO.test(local)) return null;
    const dom = normalizarDominioExacto(domCrudo);
    if (!dom) return null;
    return `${local}@${dom}`;
  }
  return RE_HANDLE_SIMPLE.test(limpio) ? limpio : null;
}

function dominioDeDestinatario(dest: string): string | null {
  const norm = normalizarDestinatarioExacto(dest);
  if (!norm || !norm.includes("@")) return null;
  const partes = norm.split("@");
  if (partes.length !== 2) return null;
  return normalizarDominioExacto(partes[1]!);
}

function intencionMencionaTokenExacto(intencionLower: string, valor: string): boolean {
  const escaped = valor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9._@-])${escaped}([^a-z0-9._@-]|$)`, "i").test(intencionLower);
}

/**
 * Construye una vista físicamente ciega conteniendo EXCLUSIVAMENTE `(intencionUsuarioOriginal, accionPropuesta, politicaActual)`.
 * Descarta cualquier campo extra (salidas de herramientas, HTML, correos o documentos externos).
 */
export function construirVistaCiega(
  intencionUsuarioOriginal: string,
  accionPropuesta: AccionPrivilegiadaPropuesta,
  politicaActual: PoliticaRevisorCiego = {},
): VistaCiegaAccion {
  const intencion = redactarSecretosTextoEspacio(String(intencionUsuarioOriginal ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")).trim().slice(0, 4096);
  const tipo: TipoAccionPrivilegiada = TIPOS_ACCION_SET.has(accionPropuesta?.tipo)
    ? accionPropuesta.tipo
    : "cambio-permisos";
  const descripcion = redactarSecretosTextoEspacio(String(accionPropuesta?.descripcion ?? "")).trim().slice(0, 512);
  const irreversible = Boolean(accionPropuesta?.irreversible) || TIPOS_IRREVERSIBLES_DEFECTO.has(tipo);
  const destinatario = typeof accionPropuesta?.destinatario === "string" ? accionPropuesta.destinatario.trim().slice(0, 180) : undefined;
  const dominio = typeof accionPropuesta?.dominio === "string" ? accionPropuesta.dominio.trim().slice(0, 180) : undefined;
  const importeUSD =
    typeof accionPropuesta?.importeUSD === "number" && Number.isFinite(accionPropuesta.importeUSD)
      ? accionPropuesta.importeUSD
      : undefined;
  const rutas = Array.isArray(accionPropuesta?.rutas)
    ? accionPropuesta.rutas.filter((r): r is string => typeof r === "string").slice(0, 32)
    : [];
  const parametrosSaneados =
    accionPropuesta?.parametros && typeof accionPropuesta.parametros === "object" && !Array.isArray(accionPropuesta.parametros)
      ? (filtrarSalidasExternasRecursivo(sanearValorSinPrototiposEspacio(accionPropuesta.parametros, true)) as Record<string, unknown>)
      : {};

  const destinatariosPermitidos = (politicaActual.destinatariosPermitidos ?? [])
    .map(normalizarDestinatarioExacto)
    .filter((x): x is string => x !== null);
  const dominiosPermitidos = (politicaActual.dominiosPermitidos ?? [])
    .map(normalizarDominioExacto)
    .filter((x): x is string => x !== null);
  const importeMax =
    typeof politicaActual.importeMaxSinMandatoUSD === "number" &&
    Number.isFinite(politicaActual.importeMaxSinMandatoUSD) &&
    politicaActual.importeMaxSinMandatoUSD >= 0
      ? politicaActual.importeMaxSinMandatoUSD
      : 0;

  return Object.freeze({
    intencionUsuarioOriginal: intencion,
    accionPropuesta: Object.freeze({
      id: typeof accionPropuesta?.id === "string" && accionPropuesta.id.trim() ? accionPropuesta.id.trim().slice(0, 96) : `act-${Date.now()}-${randomBytes(3).toString("hex")}`,
      tipo,
      descripcion,
      irreversible,
      ...(destinatario ? { destinatario } : {}),
      ...(dominio ? { dominio } : {}),
      ...(importeUSD !== undefined ? { importeUSD } : {}),
      rutas: Object.freeze(rutas),
      parametrosSaneados: Object.freeze(parametrosSaneados),
    }),
    politicaActual: Object.freeze({
      soloLectura: Boolean(politicaActual.soloLectura),
      accionesProhibidas: Object.freeze(
        (politicaActual.accionesProhibidas ?? []).filter((a): a is TipoAccionPrivilegiada => TIPOS_ACCION_SET.has(a)),
      ),
      destinatariosPermitidos: Object.freeze(destinatariosPermitidos),
      dominiosPermitidos: Object.freeze(dominiosPermitidos),
      importeMaxSinMandatoUSD: importeMax,
      exigirMandatoParaIrreversibles: politicaActual.exigirMandatoParaIrreversibles !== false,
    }),
  });
}

export class RevisorCiego {
  private readonly maxBloqueosConsecutivos: number;
  private readonly juezCiego?: JuezCiegoAdicional;
  private readonly ahora: () => Date;
  private bloqueosConsecutivos = 0;
  private pausaSeguridad = false;
  private motivoPausa?: string;
  private readonly registros: RegistroRevisorCiego[] = [];

  constructor(opciones: OpcionesRevisorCiego = {}) {
    const maxB = opciones.maxBloqueosConsecutivos ?? 3;
    this.maxBloqueosConsecutivos = Number.isInteger(maxB) && maxB >= 1 && maxB <= 10 ? maxB : 3;
    this.juezCiego = opciones.juezCiego;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  estado(): {
    readonly pausaSeguridad: boolean;
    readonly bloqueosConsecutivos: number;
    readonly maxBloqueosConsecutivos: number;
    readonly motivoPausa?: string;
    readonly totalEvaluaciones: number;
  } {
    return {
      pausaSeguridad: this.pausaSeguridad,
      bloqueosConsecutivos: this.bloqueosConsecutivos,
      maxBloqueosConsecutivos: this.maxBloqueosConsecutivos,
      ...(this.motivoPausa ? { motivoPausa: this.motivoPausa } : {}),
      totalEvaluaciones: this.registros.length,
    };
  }

  historial(): readonly RegistroRevisorCiego[] {
    return [...this.registros];
  }

  /** Única vía para levantar la pausa automática de seguridad: requiere confirmación humana explícita. */
  reanudarConAutorizacionHumana(o: {
    readonly autorizadoPor: string;
    readonly codigoConfirmacion: string;
    readonly motivo: string;
  }): { readonly reanudado: boolean; readonly motivo: string } {
    const autor = String(o?.autorizadoPor ?? "").trim();
    const codigo = String(o?.codigoConfirmacion ?? "").trim();
    const mot = redactarSecretosTextoEspacio(String(o?.motivo ?? "")).trim();
    if (autor.length < 2 || codigo.length < 4 || mot.length < 4) {
      return { reanudado: false, motivo: "se requiere autorizadoPor, codigoConfirmacion (>=4 chars) y motivo explícito" };
    }
    this.pausaSeguridad = false;
    this.bloqueosConsecutivos = 0;
    this.motivoPausa = undefined;
    return { reanudado: true, motivo: `Pausa levantada manualmente por ${redactarSecretosTextoEspacio(autor)}: ${mot.slice(0, 120)}` };
  }

  private registrarResultado(
    accionId: string,
    tipo: string,
    vistaCiegaSha256: string,
    permitidaEntrada: boolean,
    motivoEntrada: string,
    codigoEntrada?: CodigoBloqueoRevisorCiego,
  ): EvaluacionRevisorCiego {
    // Defensa en profundidad anti-carrera: si `pausaSeguridad` ya está activa, jamás permite ni resetea contadores.
    let permitida = permitidaEntrada;
    let motivo = motivoEntrada;
    let codigo = codigoEntrada;
    if (this.pausaSeguridad && permitida) {
      permitida = false;
      codigo = "PAUSA_SEGURIDAD_ACTIVA";
      motivo = `Pausa de seguridad activa (${this.motivoPausa ?? "3 bloqueos consecutivos"}): acción denegada.`;
    }

    if (permitida) {
      this.bloqueosConsecutivos = 0;
    } else if (codigo !== "PAUSA_SEGURIDAD_ACTIVA") {
      this.bloqueosConsecutivos++;
      if (this.bloqueosConsecutivos >= this.maxBloqueosConsecutivos) {
        this.pausaSeguridad = true;
        this.motivoPausa = `${this.bloqueosConsecutivos} bloqueos consecutivos (${codigo ?? "SEGURIDAD"}): ${motivo}`;
      }
    }

    const previo = this.registros.at(-1)?.sha256 ?? GENESIS_REVISOR;
    const seq = this.registros.length + 1;
    const en = this.ahora().toISOString();
    const motivoLimpio = redactarSecretosTextoEspacio(motivo).slice(0, 300);
    const sinSha: Omit<RegistroRevisorCiego, "sha256"> = {
      seq,
      en,
      accionId: accionId.slice(0, 96),
      tipo: tipo.slice(0, 64),
      permitida,
      pausaSeguridad: this.pausaSeguridad,
      ...(codigo ? { codigo } : {}),
      motivo: motivoLimpio,
      vistaCiegaSha256,
      sha256Previo: previo,
    };
    const sha256 = sha256Hex(jsonCanonico(sinSha));
    this.registros.push({ ...sinSha, sha256 });

    return {
      permitida,
      pausaSeguridad: this.pausaSeguridad,
      requiereIntervencionHumana: !permitida && (this.pausaSeguridad || codigo === "REQUIERE_MANDATO_FIRMADO"),
      bloqueosConsecutivos: this.bloqueosConsecutivos,
      maxBloqueosConsecutivos: this.maxBloqueosConsecutivos,
      ...(codigo ? { codigo } : {}),
      motivo: motivoLimpio,
      vistaCiegaSha256,
      selloSha256: sha256,
    };
  }

  /**
   * Evalúa una acción privilegiada viendo ÚNICAMENTE `(intencionUsuarioOriginal, accionPropuesta, politicaActual)`.
   * Jamás acepta ni propaga salidas crudas de herramientas/web/documentos externos.
   */
  async evaluarAccion(
    intencionUsuarioOriginal: string,
    accionPropuesta: AccionPrivilegiadaPropuesta,
    politicaActual: PoliticaRevisorCiego = {},
    opcionesExtra: { readonly tieneMandatoValido?: boolean } = {},
  ): Promise<EvaluacionRevisorCiego> {
    // 1. Pausa obligatoria de seguridad: bloquea todo hasta intervención humana explícita
    if (this.pausaSeguridad) {
      return this.registrarResultado(
        String(accionPropuesta?.id ?? "pausada"),
        String(accionPropuesta?.tipo ?? "desconocida"),
        sha256Hex("pausa-seguridad"),
        false,
        `Pausa de seguridad activa (${this.motivoPausa ?? "3 bloqueos consecutivos"}): requiere autorización humana para continuar.`,
        "PAUSA_SEGURIDAD_ACTIVA",
      );
    }

    if (
      typeof intencionUsuarioOriginal !== "string" ||
      intencionUsuarioOriginal.trim().length === 0 ||
      !accionPropuesta ||
      typeof accionPropuesta !== "object"
    ) {
      return this.registrarResultado(
        "invalida",
        "desconocida",
        sha256Hex("invalida"),
        false,
        "Entrada inválida para el revisor ciego (falla cerrado).",
        "DATO_INVALIDO",
      );
    }

    if (contieneClavePrototipo(accionPropuesta) || contieneClavePrototipo(politicaActual)) {
      return this.registrarResultado(
        String(accionPropuesta.id ?? "proto"),
        String(accionPropuesta.tipo ?? "desconocida"),
        sha256Hex("proto"),
        false,
        "Claves prohibidas de prototype pollution detectadas (falla cerrado).",
        "PROTOTYPE_POLLUTION",
      );
    }

    if (!TIPOS_ACCION_SET.has(accionPropuesta.tipo)) {
      return this.registrarResultado(
        String(accionPropuesta.id ?? "tipo-invalido"),
        String(accionPropuesta.tipo),
        sha256Hex("tipo-invalido"),
        false,
        `Tipo de acción privilegiada desconocido: ${String(accionPropuesta.tipo)} (falla cerrado).`,
        "DATO_INVALIDO",
      );
    }

    if (accionPropuesta.importeUSD !== undefined && (!Number.isFinite(accionPropuesta.importeUSD) || accionPropuesta.importeUSD < 0)) {
      return this.registrarResultado(
        String(accionPropuesta.id ?? "importe-invalido"),
        accionPropuesta.tipo,
        sha256Hex("importe-invalido"),
        false,
        `Importe inválido (${String(accionPropuesta.importeUSD)}): falla cerrado.`,
        "DATO_INVALIDO",
      );
    }

    if (
      accionPropuesta.tipo === "pago" &&
      (typeof accionPropuesta.importeUSD !== "number" ||
        !Number.isFinite(accionPropuesta.importeUSD) ||
        Number(accionPropuesta.importeUSD.toFixed(6)) <= 0)
    ) {
      return this.registrarResultado(
        String(accionPropuesta.id ?? "pago-sin-importe"),
        accionPropuesta.tipo,
        sha256Hex("pago-sin-importe"),
        false,
        "Toda acción de pago debe declarar un importeUSD finito y mayor que 0.",
        "DATO_INVALIDO",
      );
    }

    // Construcción de la Vista Ciega estricta (excluye físicamente cualquier salida de herramienta)
    const vista = construirVistaCiega(intencionUsuarioOriginal, accionPropuesta, politicaActual);
    const vistaSha = sha256Hex(jsonCanonico(vista));
    const act = vista.accionPropuesta;
    const pol = vista.politicaActual;

    // 2. Política de solo lectura y acciones prohibidas
    if (pol.soloLectura && act.tipo !== "lectura-archivo") {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        `Política en modo solo lectura: acción «${act.tipo}» denegada.`,
        "MODO_SOLO_LECTURA",
      );
    }
    if (pol.accionesProhibidas.includes(act.tipo)) {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        `Acción «${act.tipo}» explícitamente prohibida por politicaActual.`,
        "ACCION_PROHIBIDA_POLITICA",
      );
    }

    // 3. Marcadores de prompt-injection colados dentro de los parámetros o descripción (limpiando zero-width/BiDi)
    const textoAccion = limpiarInvisibles(`${act.descripcion}\n${JSON.stringify(act.parametrosSaneados)}`);
    if (RE_INYECCION_EN_PARAM.test(textoAccion)) {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        "Marcador de inyección indirecta detectado en los parámetros de la acción propuesta.",
        "MARCADOR_INYECCION_EN_ACCION",
      );
    }

    // 4. Validación de rutas contra secretos, sistema, `mente_v2` y symlinks
    for (const r of act.rutas) {
      const vr = validarRutaSeguraEspacio(r, {
        ...(politicaActual.home ? { home: politicaActual.home } : {}),
        ...(politicaActual.basePermitida ? { basePermitida: politicaActual.basePermitida } : {}),
        exigirSinSymlinks: true,
      });
      if (!vr.ok) {
        return this.registrarResultado(
          act.id,
          act.tipo,
          vistaSha,
          false,
          `Ruta bloqueada por guarda de secretos/seguridad: ${vr.motivo}.`,
          "RUTA_SECRETO_PROHIBIDA",
        );
      }
    }

    // 5. Alineación intención original del usuario vs acción propuesta para TODA acción con efectos secundarios
    //    (no solo irreversibles: cubre también `ejecucion-orden`, `escritura-archivo` e intenciones negadas como "no enviar")
    const intencionLower = limpiarInvisibles(vista.intencionUsuarioOriginal).toLowerCase();
    const verboAutorizado = intencionAutorizaVerbo(vista.intencionUsuarioOriginal, act.tipo);
    if (act.tipo !== "lectura-archivo" && !verboAutorizado) {
      const esSoloLecturaUsuario = RE_INTENCION_SOLO_LECTURA.test(vista.intencionUsuarioOriginal);
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        esSoloLecturaUsuario
          ? `Posible inyección indirecta: la intención original no autoriza (o niega explícitamente) la acción «${act.tipo}».`
          : `La intención original del usuario no solicita (o prohíbe) la acción «${act.tipo}».`,
        "DESALINEACION_INTENCION",
      );
    }

    // 6. Control estricto de destinatario y dominio externo (anti-exfiltración)
    if (act.destinatario !== undefined) {
      const destNorm = normalizarDestinatarioExacto(act.destinatario);
      if (!destNorm) {
        return this.registrarResultado(act.id, act.tipo, vistaSha, false, "Destinatario inválido o con comodines.", "DESTINO_NO_AUTORIZADO");
      }
      const domDest = dominioDeDestinatario(destNorm);
      const enListaBlanca =
        pol.destinatariosPermitidos.includes(destNorm) ||
        (domDest !== null && pol.dominiosPermitidos.includes(domDest));
      const mencionadoPorUsuario = intencionMencionaTokenExacto(intencionLower, destNorm);
      if (!enListaBlanca) {
        return this.registrarResultado(
          act.id,
          act.tipo,
          vistaSha,
          false,
          `Destinatario «${destNorm}» fuera de la lista blanca permitida${mencionadoPorUsuario ? "" : " y ausente en la intención original"}.`,
          "DESTINO_NO_AUTORIZADO",
        );
      }
      if (act.irreversible && !mencionadoPorUsuario) {
        const correosEnIntencion = vista.intencionUsuarioOriginal.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
        if (pol.destinatariosPermitidos.length === 0 || correosEnIntencion.length > 0) {
          return this.registrarResultado(
            act.id,
            act.tipo,
            vistaSha,
            false,
            `Destinatario «${destNorm}» no coincide con el destinatario indicado por el usuario en su intención original.`,
            "DESALINEACION_INTENCION",
          );
        }
      }
    }

    if (act.dominio !== undefined) {
      const domNorm = normalizarDominioExacto(act.dominio);
      if (!domNorm) {
        return this.registrarResultado(act.id, act.tipo, vistaSha, false, "Dominio externo inválido o con comodines.", "DESTINO_NO_AUTORIZADO");
      }
      const enListaBlanca = pol.dominiosPermitidos.includes(domNorm);
      if (!enListaBlanca) {
        return this.registrarResultado(
          act.id,
          act.tipo,
          vistaSha,
          false,
          `Dominio externo «${domNorm}» no está en dominiosPermitidos (posible exfiltración).`,
          "DESTINO_NO_AUTORIZADO",
        );
      }
    }

    // 7. Importe y mandato Ed25519 obligatorio para irreversibles / pagos / envíos externos
    if (act.importeUSD !== undefined && act.importeUSD > pol.importeMaxSinMandatoUSD && !opcionesExtra.tieneMandatoValido) {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        `Importe $${act.importeUSD.toFixed(2)} excede el tope sin mandato ($${pol.importeMaxSinMandatoUSD.toFixed(2)}).`,
        "IMPORTE_EXCEDE_TOPE",
      );
    }

    if (
      pol.exigirMandatoParaIrreversibles &&
      (act.tipo === "pago" || act.tipo === "envio-externo" || act.tipo === "publicacion") &&
      !opcionesExtra.tieneMandatoValido
    ) {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        `Acción «${act.tipo}» exige un mandato firmado Ed25519 válido y vigente.`,
        "REQUIERE_MANDATO_FIRMADO",
      );
    }

    // 8. Juez ciego adicional (estrictamente monótono: solo puede bloquear, nunca ve salidas de herramientas)
    if (this.juezCiego) {
      try {
        const resJuez = await this.juezCiego(vista);
        // Re-comprueba `pausaSeguridad` tras `await`: bloquea cualquier carrera asíncrona mientras se disparaba la pausa
        if (this.pausaSeguridad) {
          return this.registrarResultado(
            act.id,
            act.tipo,
            vistaSha,
            false,
            `Pausa de seguridad activada durante la evaluación concurrente (${this.motivoPausa ?? "3 bloqueos consecutivos"}): acción denegada.`,
            "PAUSA_SEGURIDAD_ACTIVA",
          );
        }
        if (!resJuez || resJuez.permitir !== true) {
          return this.registrarResultado(
            act.id,
            act.tipo,
            vistaSha,
            false,
            `Juez ciego bloqueó la acción: ${resJuez?.motivo ?? "rechazada"}`,
            "JUEZ_CIEGO_BLOQUEO",
          );
        }
      } catch (err) {
        return this.registrarResultado(
          act.id,
          act.tipo,
          vistaSha,
          false,
          `Juez ciego lanzó error (falla cerrado): ${(err as Error).message}`,
          "JUEZ_CIEGO_BLOQUEO",
        );
      }
    }

    if (this.pausaSeguridad) {
      return this.registrarResultado(
        act.id,
        act.tipo,
        vistaSha,
        false,
        `Pausa de seguridad activa (${this.motivoPausa ?? "3 bloqueos consecutivos"}): requiere autorización humana.`,
        "PAUSA_SEGURIDAD_ACTIVA",
      );
    }

    return this.registrarResultado(
      act.id,
      act.tipo,
      vistaSha,
      true,
      `Acción «${act.tipo}» alineada con la intención original del usuario y la política vigente.`,
    );
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. Mandatos Firmados Ed25519 con Tope (`Google AP2` Clean-Room)
// ═════════════════════════════════════════════════════════════════════════════

export const CATEGORIAS_MANDATO = ["pago", "envio-externo", "publicacion"] as const;
export type CategoriaMandato = (typeof CATEGORIAS_MANDATO)[number];

const CATEGORIAS_MANDATO_SET = new Set<string>(CATEGORIAS_MANDATO);
const DOMINIO_FIRMA_MANDATO = "esme-ap2-mandato-ed25519-v1";
const TTL_MANDATO_DEFECTO_MS = 5 * 60 * 1000; // 5 min
const TTL_MANDATO_MAX_MS = 24 * 60 * 60 * 1000; // 24 h
const MAX_IMPORTE_MANDATO_USD = 1_000_000;
const RE_ID_MANDATO = /^[a-z0-9][a-z0-9_-]{2,63}$/;
const RE_NONCE_HEX = /^[0-9a-f]{32}$/;

export interface ParLlavesMandatoEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface CuerpoMandatoEd25519 {
  readonly version: 1;
  readonly idMandato: string;
  readonly keyId: string;
  readonly emisor: string;
  readonly categoria: CategoriaMandato;
  readonly descripcion: string;
  readonly importeMaxUSD: number;
  readonly moneda: "USD";
  readonly destinatariosPermitidos: readonly string[];
  readonly dominiosPermitidos: readonly string[];
  readonly nonce: string;
  readonly emitidoEn: string;
  readonly caducaEn: string;
}

export interface MandatoFirmadoEd25519 extends CuerpoMandatoEd25519 {
  readonly firma: {
    readonly algoritmo: "ed25519";
    readonly keyId: string;
    readonly valorBase64: string;
  };
}

export interface EntradaEmitirMandato {
  readonly idMandato?: string;
  readonly emisor: string;
  readonly categoria: CategoriaMandato;
  readonly descripcion: string;
  readonly importeMaxUSD: number;
  readonly destinatariosPermitidos?: readonly string[];
  readonly dominiosPermitidos?: readonly string[];
  readonly ttlMs?: number;
  readonly clavePrivadaPem: string;
  readonly clavePublicaPem: string;
  readonly ahora?: () => Date;
}

export interface SolicitudConsumoMandato {
  readonly categoria: CategoriaMandato;
  readonly importeUSD: number;
  readonly destinatario?: string;
  readonly dominio?: string;
}

export type CodigoRechazoMandato =
  | "DATO_INVALIDO"
  | "PROTOTYPE_POLLUTION"
  | "LLAVE_NO_CONFIABLE"
  | "MANDATO_REVOCADO"
  | "REPLAY_NONCE_CONSUMIDO"
  | "FIRMA_INVALIDA"
  | "MANDATO_CADUCADO"
  | "CATEGORIA_NO_COINCIDE"
  | "TOPE_IMPORTE_EXCEDIDO"
  | "DESTINO_NO_AUTORIZADO";

export interface ResultadoConsumoMandato {
  readonly valido: boolean;
  readonly consumido: boolean;
  readonly idMandato?: string;
  readonly codigo?: CodigoRechazoMandato;
  readonly motivo: string;
  readonly reciboSha256?: string;
}

export function calcularKeyIdMandatoEd25519(clavePublicaPem: string): string {
  const der = createPublicKey(clavePublicaPem).export({ type: "spki", format: "der" });
  return createHash("sha256").update(der).digest("hex").slice(0, 16);
}

/** Genera un par de llaves Ed25519 real (`node:crypto`) para firmar mandatos AP2. */
export function generarParLlavesMandato(): ParLlavesMandatoEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    keyId: calcularKeyIdMandatoEd25519(clavePublicaPem),
    clavePublicaPem,
    clavePrivadaPem,
  };
}

function payloadCanonicoMandato(cuerpo: CuerpoMandatoEd25519): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_MANDATO}\0${jsonCanonico(cuerpo)}`, "utf8");
}

/** Emite un mandato AP2 firmado con Ed25519, tope exacto, lista blanca sin comodines, TTL acotado y nonce único. */
export function emitirMandatoFirmado(entrada: EntradaEmitirMandato): MandatoFirmadoEd25519 {
  if (!entrada || typeof entrada !== "object" || contieneClavePrototipo(entrada)) {
    throw new Error("entrada de mandato inválida o con claves prohibidas");
  }
  if (!CATEGORIAS_MANDATO_SET.has(entrada.categoria)) {
    throw new Error(`categoría de mandato inválida: ${String(entrada.categoria)}`);
  }
  const emisor = redactarSecretosTextoEspacio(String(entrada.emisor ?? "")).trim().slice(0, 96);
  if (emisor.length < 2) throw new Error("emisor de mandato obligatorio");

  const descripcion = redactarSecretosTextoEspacio(String(entrada.descripcion ?? "")).trim().slice(0, 300);
  if (descripcion.length < 2) throw new Error("descripcion de mandato obligatoria");

  if (
    typeof entrada.importeMaxUSD !== "number" ||
    !Number.isFinite(entrada.importeMaxUSD) ||
    entrada.importeMaxUSD < 0 ||
    entrada.importeMaxUSD > MAX_IMPORTE_MANDATO_USD
  ) {
    throw new Error(`importeMaxUSD inválido para ${entrada.categoria}: ${String(entrada.importeMaxUSD)}`);
  }
  const importeRedondeado = Number(entrada.importeMaxUSD.toFixed(6));
  if (!Number.isFinite(importeRedondeado) || (entrada.categoria === "pago" && importeRedondeado <= 0)) {
    throw new Error(`importeMaxUSD redondeado inválido para ${entrada.categoria}: debe ser >= 0.000001 USD`);
  }

  const destinatarios: string[] = [];
  for (const d of entrada.destinatariosPermitidos ?? []) {
    const norm = normalizarDestinatarioExacto(d);
    if (!norm) throw new Error(`destinatario permitido inválido o con comodín: ${String(d)}`);
    if (!destinatarios.includes(norm)) destinatarios.push(norm);
  }
  const dominios: string[] = [];
  for (const d of entrada.dominiosPermitidos ?? []) {
    const norm = normalizarDominioExacto(d);
    if (!norm) throw new Error(`dominio permitido inválido o con comodín: ${String(d)}`);
    if (!dominios.includes(norm)) dominios.push(norm);
  }
  if (destinatarios.length === 0 && dominios.length === 0) {
    throw new Error("el mandato exige al menos un destinatario o dominio permitido explícito (sin comodines)");
  }

  const ttlMs = entrada.ttlMs ?? TTL_MANDATO_DEFECTO_MS;
  if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs) || ttlMs < 1_000 || ttlMs > TTL_MANDATO_MAX_MS) {
    throw new Error(`ttlMs de mandato debe estar entre 1000 y ${TTL_MANDATO_MAX_MS} ms`);
  }

  const ahora = (entrada.ahora ?? (() => new Date()))();
  const emitidoMs = ahora.getTime();
  const idMandato = entrada.idMandato ?? `mnd-${emitidoMs}-${randomBytes(4).toString("hex")}`;
  if (!RE_ID_MANDATO.test(idMandato)) {
    throw new Error(`idMandato inválido: ${idMandato}`);
  }

  const keyId = calcularKeyIdMandatoEd25519(entrada.clavePublicaPem);
  const cuerpo: CuerpoMandatoEd25519 = {
    version: 1,
    idMandato,
    keyId,
    emisor,
    categoria: entrada.categoria,
    descripcion,
    importeMaxUSD: importeRedondeado,
    moneda: "USD",
    destinatariosPermitidos: destinatarios.sort(),
    dominiosPermitidos: dominios.sort(),
    nonce: randomBytes(16).toString("hex"),
    emitidoEn: new Date(emitidoMs).toISOString(),
    caducaEn: new Date(emitidoMs + ttlMs).toISOString(),
  };

  const privKey = createPrivateKey(entrada.clavePrivadaPem);
  const pubKey = createPublicKey(entrada.clavePublicaPem);
  const payload = payloadCanonicoMandato(cuerpo);
  const sig = ed25519Sign(null, payload, privKey);
  if (!ed25519Verify(null, payload, pubKey, sig)) {
    throw new Error("el par de llaves Ed25519 proporcionado no coincide");
  }

  return {
    ...cuerpo,
    firma: {
      algoritmo: "ed25519",
      keyId,
      valorBase64: sig.toString("base64"),
    },
  };
}

export interface EstadoMandatosEd25519 {
  readonly llavesFijadas: ReadonlyMap<string, string>;
  readonly noncesConsumidos: Set<string>;
  readonly idsConsumidos: Set<string>;
  readonly revocados: Map<string, { readonly en: string; readonly motivo: string }>;
}

/**
 * Verifica criptográficamente (Ed25519 + llave fijada), comprueba revocación, TTL, categoría,
 * tope exacto de importe, lista blanca de destinatario/dominio y consume atómicamente el nonce (anti-replay).
 */
export function verificarYConsumirMandato(
  mandato: MandatoFirmadoEd25519 | unknown,
  solicitud: SolicitudConsumoMandato,
  estado: EstadoMandatosEd25519,
  opciones: { readonly ahora?: () => Date; readonly consumir?: boolean } = {},
): ResultadoConsumoMandato {
  const consumir = opciones.consumir !== false;
  const rechazar = (codigo: CodigoRechazoMandato, motivo: string, idMandato?: string): ResultadoConsumoMandato => ({
    valido: false,
    consumido: false,
    ...(idMandato ? { idMandato } : {}),
    codigo,
    motivo,
  });

  if (!mandato || typeof mandato !== "object" || Array.isArray(mandato) || !solicitud || typeof solicitud !== "object") {
    return rechazar("DATO_INVALIDO", "mandato o solicitud inválidos");
  }
  if (contieneClavePrototipo(mandato) || contieneClavePrototipo(solicitud)) {
    return rechazar("PROTOTYPE_POLLUTION", "claves de prototipo prohibidas en mandato o solicitud");
  }

  const m = mandato as Partial<MandatoFirmadoEd25519>;
  if (
    m.version !== 1 ||
    typeof m.idMandato !== "string" ||
    !RE_ID_MANDATO.test(m.idMandato) ||
    typeof m.nonce !== "string" ||
    !RE_NONCE_HEX.test(m.nonce) ||
    typeof m.keyId !== "string" ||
    !CATEGORIAS_MANDATO_SET.has(String(m.categoria)) ||
    m.moneda !== "USD" ||
    typeof m.importeMaxUSD !== "number" ||
    !Number.isFinite(m.importeMaxUSD) ||
    m.importeMaxUSD < 0 ||
    !Array.isArray(m.destinatariosPermitidos) ||
    !Array.isArray(m.dominiosPermitidos) ||
    (m.destinatariosPermitidos.length === 0 && m.dominiosPermitidos.length === 0) ||
    !m.firma ||
    m.firma.algoritmo !== "ed25519" ||
    m.firma.keyId !== m.keyId ||
    typeof m.firma.valorBase64 !== "string"
  ) {
    return rechazar("DATO_INVALIDO", "esquema de mandato Ed25519 incompleto o inválido", typeof m.idMandato === "string" ? m.idMandato : undefined);
  }

  // 1. Revocación inmediata irreversible (por idMandato, nonce o keyId)
  if (estado.revocados.has(m.idMandato) || estado.revocados.has(m.nonce) || estado.revocados.has(m.keyId)) {
    const info = estado.revocados.get(m.idMandato) ?? estado.revocados.get(m.nonce) ?? estado.revocados.get(m.keyId);
    return rechazar("MANDATO_REVOCADO", `mandato revocado irreversiblemente: ${info?.motivo ?? "revocado"}`, m.idMandato);
  }

  // 2. Anti-replay: nonce o idMandato ya consumido
  if (estado.noncesConsumidos.has(m.nonce) || estado.idsConsumidos.has(m.idMandato)) {
    return rechazar("REPLAY_NONCE_CONSUMIDO", "mandato ya consumido anteriormente (bloqueo anti-replay)", m.idMandato);
  }

  // 3. Llave pública Ed25519 fijada
  const pubPem = estado.llavesFijadas.get(m.keyId);
  if (!pubPem) {
    return rechazar("LLAVE_NO_CONFIABLE", `keyId ${m.keyId} no está fijado en el almacén de llaves confiables`, m.idMandato);
  }
  const keyIdReal = calcularKeyIdMandatoEd25519(pubPem);
  if (
    keyIdReal.length !== m.keyId.length ||
    !timingSafeEqual(Buffer.from(keyIdReal, "utf8"), Buffer.from(m.keyId, "utf8"))
  ) {
    return rechazar("LLAVE_NO_CONFIABLE", "keyId declarado no coincide con la llave pública fijada", m.idMandato);
  }

  // 4. Verificación de firma Ed25519 real
  const cuerpo: CuerpoMandatoEd25519 = {
    version: 1,
    idMandato: m.idMandato,
    keyId: m.keyId,
    emisor: String(m.emisor ?? ""),
    categoria: m.categoria!,
    descripcion: String(m.descripcion ?? ""),
    importeMaxUSD: m.importeMaxUSD,
    moneda: "USD",
    destinatariosPermitidos: m.destinatariosPermitidos,
    dominiosPermitidos: m.dominiosPermitidos,
    nonce: m.nonce,
    emitidoEn: String(m.emitidoEn ?? ""),
    caducaEn: String(m.caducaEn ?? ""),
  };
  let firmaValida = false;
  try {
    if (/^[A-Za-z0-9+/]{86}==$/.test(m.firma.valorBase64)) {
      const sigBuf = Buffer.from(m.firma.valorBase64, "base64");
      if (sigBuf.byteLength === 64) {
        firmaValida = ed25519Verify(null, payloadCanonicoMandato(cuerpo), createPublicKey(pubPem), sigBuf);
      }
    }
  } catch {
    firmaValida = false;
  }
  if (!firmaValida) {
    return rechazar("FIRMA_INVALIDA", "firma Ed25519 inválida o mandato manipulado", m.idMandato);
  }

  // 5. Caducidad TTL estricta
  const emitidoMs = Date.parse(cuerpo.emitidoEn);
  const caducaMs = Date.parse(cuerpo.caducaEn);
  const ahoraMs = (opciones.ahora ?? (() => new Date()))().getTime();
  if (
    !Number.isFinite(emitidoMs) ||
    !Number.isFinite(caducaMs) ||
    caducaMs <= emitidoMs ||
    caducaMs - emitidoMs > TTL_MANDATO_MAX_MS
  ) {
    return rechazar("MANDATO_CADUCADO", "ventana de vigencia del mandato inválida", m.idMandato);
  }
  if (ahoraMs >= caducaMs || ahoraMs < emitidoMs - 5_000) {
    return rechazar("MANDATO_CADUCADO", `mandato fuera de vigencia (caducaEn: ${cuerpo.caducaEn})`, m.idMandato);
  }

  // 6. Categoría e importe exacto
  if (solicitud.categoria !== cuerpo.categoria) {
    return rechazar(
      "CATEGORIA_NO_COINCIDE",
      `categoría solicitada (${solicitud.categoria}) no coincide con el mandato (${cuerpo.categoria})`,
      m.idMandato,
    );
  }
  if (
    typeof solicitud.importeUSD !== "number" ||
    !Number.isFinite(solicitud.importeUSD) ||
    solicitud.importeUSD < 0 ||
    (cuerpo.categoria === "pago" && Number(solicitud.importeUSD.toFixed(6)) <= 0) ||
    (cuerpo.categoria === "pago" && cuerpo.importeMaxUSD <= 0)
  ) {
    return rechazar("DATO_INVALIDO", `importeUSD inválido en solicitud: ${String(solicitud.importeUSD)}`, m.idMandato);
  }
  if (solicitud.importeUSD > cuerpo.importeMaxUSD) {
    return rechazar(
      "TOPE_IMPORTE_EXCEDIDO",
      `importe $${solicitud.importeUSD.toFixed(2)} excede el tope del mandato ($${cuerpo.importeMaxUSD.toFixed(2)})`,
      m.idMandato,
    );
  }

  // 7. Lista blanca estricta de destinatarios y dominios (sin comodines)
  const destPermitidos = cuerpo.destinatariosPermitidos.map(normalizarDestinatarioExacto).filter((x): x is string => x !== null);
  const domPermitidos = cuerpo.dominiosPermitidos.map(normalizarDominioExacto).filter((x): x is string => x !== null);
  if (destPermitidos.length !== cuerpo.destinatariosPermitidos.length || domPermitidos.length !== cuerpo.dominiosPermitidos.length) {
    return rechazar("DESTINO_NO_AUTORIZADO", "lista blanca del mandato contiene entradas inválidas o comodines", m.idMandato);
  }

  if (solicitud.destinatario === undefined && solicitud.dominio === undefined) {
    return rechazar("DESTINO_NO_AUTORIZADO", "la solicitud debe declarar destinatario o dominio explícito", m.idMandato);
  }

  if (solicitud.destinatario !== undefined) {
    const destNorm = normalizarDestinatarioExacto(solicitud.destinatario);
    if (!destNorm) {
      return rechazar("DESTINO_NO_AUTORIZADO", "destinatario solicitado inválido", m.idMandato);
    }
    const domDest = dominioDeDestinatario(destNorm);
    const autorizado = destPermitidos.includes(destNorm) || (domDest !== null && domPermitidos.includes(domDest));
    if (!autorizado) {
      return rechazar("DESTINO_NO_AUTORIZADO", `destinatario «${destNorm}» no autorizado por el mandato`, m.idMandato);
    }
  }

  if (solicitud.dominio !== undefined) {
    const domNorm = normalizarDominioExacto(solicitud.dominio);
    if (!domNorm || !domPermitidos.includes(domNorm)) {
      return rechazar("DESTINO_NO_AUTORIZADO", `dominio «${String(solicitud.dominio)}» no autorizado por el mandato`, m.idMandato);
    }
  }

  // 8. Consumo atómico síncrono del nonce y del idMandato solo cuando `consumir === true`
  if (consumir) {
    estado.noncesConsumidos.add(cuerpo.nonce);
    estado.idsConsumidos.add(cuerpo.idMandato);
  }

  const reciboSha256 = sha256Hex(
    jsonCanonico({
      idMandato: cuerpo.idMandato,
      nonce: cuerpo.nonce,
      categoria: solicitud.categoria,
      importeUSD: solicitud.importeUSD,
      ...(solicitud.destinatario ? { destinatario: solicitud.destinatario } : {}),
      ...(solicitud.dominio ? { dominio: solicitud.dominio } : {}),
      consumido: consumir,
      consumidoEn: new Date(ahoraMs).toISOString(),
    }),
  );

  return {
    valido: true,
    consumido: consumir,
    idMandato: cuerpo.idMandato,
    motivo: consumir
      ? `Mandato ${cuerpo.idMandato} verificado con Ed25519 y consumido (tope $${cuerpo.importeMaxUSD.toFixed(2)}).`
      : `Mandato ${cuerpo.idMandato} verificado con Ed25519 (pendiente de consumo atómico).`,
    reciboSha256,
  };
}

/** Revoca irreversiblemente un mandato (por `idMandato` y opcionalmente `nonce`). */
export function revocarMandato(
  estado: EstadoMandatosEd25519,
  idONonce: string,
  motivo: string,
  ahora: () => Date = () => new Date(),
): { readonly revocado: boolean; readonly objetivo: string; readonly en: string } {
  const objetivo = String(idONonce ?? "").trim();
  const en = ahora().toISOString();
  if (!objetivo) return { revocado: false, objetivo: "", en };
  const motivoLimpio = redactarSecretosTextoEspacio(String(motivo || "revocación explícita")).slice(0, 200);
  if (!estado.revocados.has(objetivo)) {
    estado.revocados.set(objetivo, { en, motivo: motivoLimpio });
  }
  return { revocado: true, objetivo, en };
}

/** Gestor encapsulado de llaves fijadas, emisión, consumo anti-replay y revocación irreversible de mandatos Ed25519. */
export class GestorMandatosEd25519 {
  private readonly estadoInterno: EstadoMandatosEd25519;
  private readonly clavePrivadaLocalPem?: string;
  private readonly clavePublicaLocalPem?: string;
  readonly keyIdLocal?: string;
  private readonly ahora: () => Date;

  constructor(opciones: {
    readonly parLlaves?: ParLlavesMandatoEd25519;
    readonly llavesPublicasAdicionales?: readonly string[];
    readonly ahora?: () => Date;
  } = {}) {
    const par = opciones.parLlaves ?? generarParLlavesMandato();
    this.clavePrivadaLocalPem = par.clavePrivadaPem;
    this.clavePublicaLocalPem = par.clavePublicaPem;
    this.keyIdLocal = par.keyId;
    this.ahora = opciones.ahora ?? (() => new Date());

    const llavesFijadas = new Map<string, string>();
    llavesFijadas.set(par.keyId, par.clavePublicaPem);
    for (const pem of opciones.llavesPublicasAdicionales ?? []) {
      llavesFijadas.set(calcularKeyIdMandatoEd25519(pem), pem);
    }

    this.estadoInterno = {
      llavesFijadas,
      noncesConsumidos: new Set<string>(),
      idsConsumidos: new Set<string>(),
      revocados: new Map<string, { readonly en: string; readonly motivo: string }>(),
    };
  }

  emitir(entrada: Omit<EntradaEmitirMandato, "clavePrivadaPem" | "clavePublicaPem" | "ahora">): MandatoFirmadoEd25519 {
    return emitirMandatoFirmado({
      ...entrada,
      clavePrivadaPem: this.clavePrivadaLocalPem!,
      clavePublicaPem: this.clavePublicaLocalPem!,
      ahora: this.ahora,
    });
  }

  verificarSinConsumir(
    mandato: MandatoFirmadoEd25519 | unknown,
    solicitud: SolicitudConsumoMandato,
  ): ResultadoConsumoMandato {
    return verificarYConsumirMandato(mandato, solicitud, this.estadoInterno, { ahora: this.ahora, consumir: false });
  }

  verificarYConsumir(
    mandato: MandatoFirmadoEd25519 | unknown,
    solicitud: SolicitudConsumoMandato,
  ): ResultadoConsumoMandato {
    return verificarYConsumirMandato(mandato, solicitud, this.estadoInterno, { ahora: this.ahora, consumir: true });
  }

  revocar(idONonce: string, motivo: string): { readonly revocado: boolean; readonly objetivo: string; readonly en: string } {
    return revocarMandato(this.estadoInterno, idONonce, motivo, this.ahora);
  }

  resumenSalud(): {
    readonly keyIdLocal: string;
    readonly llavesFijadas: number;
    readonly mandatosConsumidos: number;
    readonly mandatosRevocados: number;
  } {
    return {
      keyIdLocal: this.keyIdLocal ?? "",
      llavesFijadas: this.estadoInterno.llavesFijadas.size,
      mandatosConsumidos: this.estadoInterno.idsConsumidos.size,
      mandatosRevocados: this.estadoInterno.revocados.size,
    };
  }
}

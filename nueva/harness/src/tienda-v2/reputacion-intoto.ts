// Motor de Reputación por Recibos Criptográficos (`in-toto Statement v1` + Cota Wilson 95 %, Invención I11):
// Reemplaza estrellas y likes manipulables por evidencia criptográfica auditable de ejecuciones reales en la Tienda Esme:
//  - Verifica firmas Ed25519 (`node:crypto`) sobre atestaciones `https://in-toto.io/Statement/v1`.
//  - Bloquea replay de recibos por `idRecibo`, `nonce` y `selloStatementSha256`.
//  - Bloquea auto-calificación Sybil (el autor o su llave/organización nunca puede inflar su propia cota; exige quórum
//    de emisores independientes y tope por emisor para ranking verificado).
//  - Calcula cota inferior de Wilson al 95 % (`intervaloWilson`) y mediana real de `costePorResultadoComprobadoUSD`.
//  - Integra alertas e incidentes del `SistemaInmuneColectivo`: cualquier vacuna bloqueante o incidente crítico/alto
//    descalifica inmediatamente el paquete en la Tienda (`cotaWilsonRanking = 0`, `elegibleTienda = false`).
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
import { intervaloWilson } from "../fuerza/estadistica.js";
import type { Intervalo } from "../fuerza/tipos.js";
import type { SeveridadVacuna, SistemaInmuneColectivo } from "../inmunidad/sistema-inmune.js";

export const IN_TOTO_STATEMENT_V1_TYPE = "https://in-toto.io/Statement/v1" as const;
export const ESME_EJECUCION_TIENDA_PREDICATE_TYPE = "https://esme.dev/attestations/ejecucion-tienda/v1" as const;

const DOMINIO_FIRMA_REPUTACION = "esme-tienda-intoto-reputacion-v1";
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const RE_ID_SEGURO = /^[a-z0-9][a-z0-9._:@/-]{1,127}$/i;
/** Permite nombres de paquete planos o scoped (`@scope/pkg`), pero JAMÁS `@` embebido ni `#`. */
const RE_PAQUETE_ID = /^(?:@[a-z0-9][a-z0-9._-]{0,40}\/)?[a-z0-9][a-z0-9._-]{1,80}$/i;
/** Prohíbe `@`, `#`, `/` y `:` en `versionPaquete` para eliminar toda confusión de delimitadores. */
const RE_VERSION_PAQUETE = /^[a-z0-9][a-z0-9._+-]{0,63}$/i;
const SEVERIDADES_INCIDENTE_SET = new Set<string>(["baja", "media", "alta", "critica"]);
const ESTADOS_REPUTACION_SET = new Set<string>(["verificado", "sin-quorum", "descalificado-inmune", "sin-datos"]);
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
const RE_NONCE_HEX = /^[0-9a-f]{32}$/;
const RE_BASE64URL_SIG = /^[A-Za-z0-9_-]{86}$/;
const MAX_DERIVA_FUTURA_RECIBO_MS = 5 * 60 * 1_000;
const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export type ParLlavesReputacionEd25519 = {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
};

export type EmisorReputacionConfiable = {
  readonly emisorId: string;
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly organizacion?: string;
  readonly activo: boolean;
};

export type PredicadoEjecucionTiendaV1 = {
  readonly idRecibo: string;
  readonly nonce: string;
  readonly paqueteId: string;
  readonly versionPaquete: string;
  readonly autorPaqueteId: string;
  readonly autorKeyId?: string;
  readonly emisorId: string;
  readonly organizacionEmisor?: string;
  readonly keyId: string;
  readonly exito: boolean;
  readonly costePorResultadoComprobadoUSD: number | null;
  readonly duracionMs: number;
  readonly ejecutadoEn: string;
  readonly entornoVerificado: boolean;
  readonly selloEvidenciaSha256: string;
};

export type StatementInTotoEjecucionTiendaV1 = {
  readonly _type: typeof IN_TOTO_STATEMENT_V1_TYPE;
  readonly subject: readonly [
    {
      readonly name: string;
      readonly digest: { readonly sha256: string };
    },
  ];
  readonly predicateType: typeof ESME_EJECUCION_TIENDA_PREDICATE_TYPE;
  readonly predicate: PredicadoEjecucionTiendaV1;
};

export type ReciboInTotoFirmadoEd25519 = {
  readonly statement: StatementInTotoEjecucionTiendaV1;
  readonly selloStatementSha256: string;
  readonly firma: {
    readonly algoritmo: "ed25519";
    readonly keyId: string;
    readonly valorBase64Url: string;
  };
};

export type CodigoRechazoReciboInToto =
  | "ESTRUCTURA_INVALIDA"
  | "PROTOTYPE_POLLUTION"
  | "EMISOR_NO_CONFIABLE"
  | "FIRMA_INVALIDA"
  | "SELLO_ALTERADO"
  | "REPLAY_DETECTADO"
  | "AUTO_CALIFICACION_SYBIL"
  | "ENTORNO_NO_VERIFICADO"
  | "FECHA_INVALIDA"
  | "TOPE_EMISOR_EXCEDIDO";

export type ResultadoRegistroReciboInToto =
  | { readonly ok: true; readonly idRecibo: string; readonly paqueteClave: string; readonly selloStatementSha256: string }
  | { readonly ok: false; readonly codigo: CodigoRechazoReciboInToto; readonly motivo: string };

export type IncidenteInmunePaquete = {
  readonly incidenteId: string;
  readonly paqueteId: string;
  readonly versionPaquete?: string;
  readonly sha256Paquete?: string;
  readonly severidad: SeveridadVacuna;
  readonly bloqueante: boolean;
  readonly motivo: string;
  readonly registradoEn: string;
};

export type EstadoReputacionPaquete = "verificado" | "sin-quorum" | "descalificado-inmune" | "sin-datos";

export type ReputacionPaqueteInToto = {
  readonly paqueteId: string;
  readonly versionPaquete: string;
  readonly sha256Paquete: string;
  readonly autorPaqueteId: string;
  readonly estadoReputacion: EstadoReputacionPaquete;
  readonly elegibleTienda: boolean;
  readonly totalEjecucionesVerificadas: number;
  readonly exitosVerificados: number;
  readonly tasaExitoObservada: number | null;
  readonly intervaloWilson95: Intervalo;
  readonly cotaWilson95: number;
  readonly cotaWilsonRanking: number;
  readonly medianaCostePorResultadoUSD: number | null;
  readonly emisoresIndependientes: number;
  readonly quorumMinimoRequerido: number;
  readonly cumpleQuorum: boolean;
  readonly incidentesInmunesActivos: readonly string[];
  readonly penalizacionInmune: number;
  readonly descalificadoPorInmunidad: boolean;
};

export type RankingReputacionTienda = {
  readonly version: 1;
  readonly generadoEn: string;
  readonly quorumMinimoEmisores: number;
  readonly entradas: readonly ReputacionPaqueteInToto[];
  readonly selloSha256: string;
};

// ---- Utilidades internas fail-closed --------------------------------------------------------------------------------

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function auditarSinPrototipoReputacion(
  valor: unknown,
  ruta = "entrada",
  vistos: WeakSet<object> = new WeakSet(),
  prof = 0,
): string | null {
  if (prof > 24) return `profundidad excesiva en ${ruta}`;
  if (valor === null || valor === undefined || typeof valor !== "object") return null;
  if (vistos.has(valor)) return `referencia circular prohibida en ${ruta}`;
  vistos.add(valor);
  try {
    if (Object.getOwnPropertySymbols(valor).length > 0) {
      return `propiedades Symbol prohibidas en ${ruta}`;
    }
    if (Array.isArray(valor)) {
      for (let i = 0; i < valor.length; i++) {
        const err = auditarSinPrototipoReputacion(valor[i], `${ruta}[${i}]`, vistos, prof + 1);
        if (err) return err;
      }
      return null;
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) {
      return `prototipo no estándar prohibido en ${ruta}`;
    }
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        return `clave de prototipo prohibida en ${ruta}.${k}`;
      }
      const err = auditarSinPrototipoReputacion((valor as Record<string, unknown>)[k], `${ruta}.${k}`, vistos, prof + 1);
      if (err) return err;
    }
    return null;
  } finally {
    vistos.delete(valor);
  }
}

export function calcularKeyIdReputacionEd25519(clavePublicaPem: string): string {
  const pubKey = createPublicKey(clavePublicaPem);
  if (pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error(`se exige llave pública Ed25519, recibido: ${String(pubKey.asymmetricKeyType)}`);
  }
  const der = pubKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(der).digest("hex").slice(0, 16);
}

/** Genera un par de llaves Ed25519 real (`node:crypto`) para emisores de recibos `in-toto`. */
export function generarParLlavesReputacion(): ParLlavesReputacionEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    keyId: calcularKeyIdReputacionEd25519(clavePublicaPem),
    clavePublicaPem,
    clavePrivadaPem,
  };
}

function payloadFirmaInToto(selloStatementSha256: string, statementCanonico: string): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_REPUTACION}\n${selloStatementSha256}\n${statementCanonico}`, "utf8");
}

function calcularMediana(valores: readonly number[]): number | null {
  if (valores.length === 0) return null;
  const ord = [...valores].sort((a, b) => a - b);
  const mid = Math.floor(ord.length / 2);
  if (ord.length % 2 === 1) return ord[mid]!;
  return (ord[mid - 1]! + ord[mid]!) / 2;
}

/** Emite una atestación `in-toto Statement v1` firmada con Ed25519 de una ejecución real de paquete en Tienda. */
export function emitirReciboInTotoEjecucion(entrada: {
  readonly idRecibo?: string;
  readonly paqueteId: string;
  readonly versionPaquete: string;
  readonly sha256Paquete: string;
  readonly autorPaqueteId: string;
  readonly autorKeyId?: string;
  readonly emisorId: string;
  readonly organizacionEmisor?: string;
  readonly exito: boolean;
  readonly costePorResultadoComprobadoUSD: number | null;
  readonly duracionMs: number;
  readonly selloEvidenciaSha256: string;
  readonly entornoVerificado?: boolean;
  readonly llavesEmisor: ParLlavesReputacionEd25519;
  readonly ahora?: () => Date;
}): ReciboInTotoFirmadoEd25519 {
  const errProto = auditarSinPrototipoReputacion(entrada, "emitirReciboInToto");
  if (errProto) throw new Error(errProto);

  if (!RE_PAQUETE_ID.test(entrada.paqueteId) || !RE_VERSION_PAQUETE.test(entrada.versionPaquete)) {
    throw new Error("paqueteId o versionPaquete inválidos (versionPaquete no puede contener '@' ni '#')");
  }
  if (!RE_SHA256_HEX.test(entrada.sha256Paquete) || !RE_SHA256_HEX.test(entrada.selloEvidenciaSha256)) {
    throw new Error("sha256Paquete y selloEvidenciaSha256 deben ser SHA-256 hexadecimales válidos");
  }
  if (!RE_ID_SEGURO.test(entrada.autorPaqueteId) || !RE_ID_SEGURO.test(entrada.emisorId)) {
    throw new Error("autorPaqueteId o emisorId inválidos");
  }
  if (typeof entrada.exito !== "boolean") {
    throw new Error("exito debe ser booleano");
  }
  if (
    entrada.costePorResultadoComprobadoUSD !== null &&
    (typeof entrada.costePorResultadoComprobadoUSD !== "number" ||
      !Number.isFinite(entrada.costePorResultadoComprobadoUSD) ||
      entrada.costePorResultadoComprobadoUSD < 0)
  ) {
    throw new Error("costePorResultadoComprobadoUSD debe ser null o número finito >= 0");
  }
  if (typeof entrada.duracionMs !== "number" || !Number.isFinite(entrada.duracionMs) || entrada.duracionMs < 0) {
    throw new Error("duracionMs debe ser finito >= 0");
  }

  const privKey = createPrivateKey(entrada.llavesEmisor.clavePrivadaPem);
  const pubKey = createPublicKey(entrada.llavesEmisor.clavePublicaPem);
  if (privKey.asymmetricKeyType !== "ed25519" || pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error("se exigen llaves Ed25519 válidas");
  }
  const keyIdReal = calcularKeyIdReputacionEd25519(entrada.llavesEmisor.clavePublicaPem);
  if (keyIdReal !== entrada.llavesEmisor.keyId) {
    throw new Error("keyId no coincide con la clave pública del emisor");
  }

  const ahoraIso = (entrada.ahora ?? (() => new Date()))().toISOString();
  const idRecibo = entrada.idRecibo ?? `rec-intoto-${randomBytes(8).toString("hex")}`;
  if (!RE_ID_SEGURO.test(idRecibo)) {
    throw new Error(`idRecibo inválido: ${idRecibo}`);
  }

  const statement: StatementInTotoEjecucionTiendaV1 = {
    _type: IN_TOTO_STATEMENT_V1_TYPE,
    subject: [
      {
        name: `${entrada.paqueteId}@${entrada.versionPaquete}`,
        digest: { sha256: entrada.sha256Paquete },
      },
    ],
    predicateType: ESME_EJECUCION_TIENDA_PREDICATE_TYPE,
    predicate: {
      idRecibo,
      nonce: randomBytes(16).toString("hex"),
      paqueteId: entrada.paqueteId,
      versionPaquete: entrada.versionPaquete,
      autorPaqueteId: entrada.autorPaqueteId,
      ...(entrada.autorKeyId ? { autorKeyId: entrada.autorKeyId } : {}),
      emisorId: entrada.emisorId,
      ...(entrada.organizacionEmisor ? { organizacionEmisor: entrada.organizacionEmisor } : {}),
      keyId: keyIdReal,
      exito: entrada.exito,
      costePorResultadoComprobadoUSD: entrada.costePorResultadoComprobadoUSD,
      duracionMs: entrada.duracionMs,
      ejecutadoEn: ahoraIso,
      entornoVerificado: entrada.entornoVerificado ?? true,
      selloEvidenciaSha256: entrada.selloEvidenciaSha256,
    },
  };

  const canon = jsonCanonico(statement);
  const selloStatementSha256 = sha256Hex(canon);
  const sig = ed25519Sign(null, payloadFirmaInToto(selloStatementSha256, canon), privKey);
  if (!ed25519Verify(null, payloadFirmaInToto(selloStatementSha256, canon), pubKey, sig)) {
    throw new Error("el par de llaves Ed25519 no coincide");
  }

  return {
    statement,
    selloStatementSha256,
    firma: {
      algoritmo: "ed25519",
      keyId: keyIdReal,
      valorBase64Url: sig.toString("base64url"),
    },
  };
}

// =====================================================================================================================
// Registro de Reputación `in-toto` + Cota Wilson 95 % + Anti-Replay + Anti-Sybil + Sistema Inmune
// =====================================================================================================================

type RegistroInternoRecibo = {
  readonly recibo: ReciboInTotoFirmadoEd25519;
  readonly emisorKeyId: string;
};

type EntradaMapaPaquete = {
  readonly paqueteId: string;
  readonly versionPaquete: string;
  readonly sha256Paquete: string;
  readonly recibos: RegistroInternoRecibo[];
};

function claveInternaPaquete(paqueteId: string, versionPaquete: string, sha256Paquete: string): string {
  return jsonCanonico([paqueteId, versionPaquete, sha256Paquete]);
}

export type OpcionesRegistroReputacion = {
  /** Número mínimo de emisores independientes para considerar la reputación «verificada» (por defecto 2). */
  readonly quorumMinimoEmisoresIndependientes?: number;
  /** Máximo de recibos que un mismo emisor puede aportar a un mismo paquete@versión (anti-inundación Sybil, defecto 50). */
  readonly maxRecibosPorEmisorYPaquete?: number;
  /** Instancia opcional de `SistemaInmuneColectivo` consultada en vivo al calcular reputación y ranking. */
  readonly sistemaInmune?: SistemaInmuneColectivo;
  readonly ahora?: () => Date;
};

export class RegistroReputacionInToto {
  private readonly emisores = new Map<string, EmisorReputacionConfiable>();
  private readonly llavesRevocadas = new Set<string>();
  private readonly recibosPorPaquete = new Map<string, EntradaMapaPaquete>();
  private readonly idsConsumidos = new Set<string>();
  private readonly noncesConsumidos = new Set<string>();
  private readonly sellosConsumidos = new Set<string>();
  private readonly evidenciasConsumidasPorPaquete = new Set<string>();
  private readonly incidentesInmunes: IncidenteInmunePaquete[] = [];
  private readonly autoresConocidosPaquete = new Map<string, { readonly autorId: string; readonly autorKeyId?: string }>();
  private readonly quorumMinimo: number;
  private readonly maxRecibosPorEmisor: number;
  private readonly sistemaInmune?: SistemaInmuneColectivo;
  private readonly ahora: () => Date;

  constructor(opciones: OpcionesRegistroReputacion = {}) {
    const q = opciones.quorumMinimoEmisoresIndependientes ?? 2;
    const maxPorEmisor = opciones.maxRecibosPorEmisorYPaquete ?? 50;
    if (!Number.isInteger(q) || q < 1 || q > 100) {
      throw new RangeError(`quorumMinimoEmisoresIndependientes inválido (1..100): ${String(q)}`);
    }
    if (!Number.isInteger(maxPorEmisor) || maxPorEmisor < 1 || maxPorEmisor > 10_000) {
      throw new RangeError(`maxRecibosPorEmisorYPaquete inválido (1..10000): ${String(maxPorEmisor)}`);
    }
    this.quorumMinimo = q;
    this.maxRecibosPorEmisor = maxPorEmisor;
    this.sistemaInmune = opciones.sistemaInmune;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  registrarEmisor(emisor: {
    readonly emisorId: string;
    readonly clavePublicaPem: string;
    readonly organizacion?: string;
  }): EmisorReputacionConfiable {
    const errProto = auditarSinPrototipoReputacion(emisor, "emisor");
    if (errProto) throw new Error(errProto);
    if (!RE_ID_SEGURO.test(emisor.emisorId)) {
      throw new Error(`emisorId inválido: ${String(emisor.emisorId)}`);
    }
    if (emisor.organizacion !== undefined && (typeof emisor.organizacion !== "string" || !RE_ID_SEGURO.test(emisor.organizacion))) {
      throw new Error(`organizacion inválida: ${String(emisor.organizacion)}`);
    }
    const keyId = calcularKeyIdReputacionEd25519(emisor.clavePublicaPem);
    if (this.llavesRevocadas.has(keyId)) {
      throw new Error(`llave de emisor «${keyId}» fue revocada irreversiblemente y no puede reactivarse`);
    }
    const registro: EmisorReputacionConfiable = {
      emisorId: emisor.emisorId,
      keyId,
      clavePublicaPem: emisor.clavePublicaPem,
      ...(emisor.organizacion ? { organizacion: emisor.organizacion } : {}),
      activo: true,
    };
    this.emisores.set(keyId, registro);
    return structuredClone(registro);
  }

  revocarEmisor(keyId: string): boolean {
    const limpio = String(keyId ?? "").trim();
    if (!limpio) return false;
    this.llavesRevocadas.add(limpio);
    const em = this.emisores.get(limpio);
    if (!em) return false;
    this.emisores.set(limpio, { ...em, activo: false });
    return true;
  }

  /** Registra el autor/llave oficial de un paquete para reforzar bloqueo anti-Sybil aunque un recibo mienta sobre `autorPaqueteId`. */
  registrarAutorPaquete(paqueteId: string, autorId: string, autorKeyId?: string): void {
    if (!RE_PAQUETE_ID.test(paqueteId) || !RE_ID_SEGURO.test(autorId)) {
      throw new Error("paqueteId o autorId inválidos");
    }
    this.autoresConocidosPaquete.set(paqueteId, { autorId, ...(autorKeyId ? { autorKeyId } : {}) });
  }

  /** Registra un incidente inmune explícito contra un paquete o SHA-256 (penaliza o descalifica de inmediato). */
  registrarIncidenteInmune(incidente: Omit<IncidenteInmunePaquete, "registradoEn"> & { readonly registradoEn?: string }): void {
    const errProto = auditarSinPrototipoReputacion(incidente, "incidenteInmune");
    if (errProto) throw new Error(errProto);
    if (!RE_ID_SEGURO.test(incidente.incidenteId) || !RE_PAQUETE_ID.test(incidente.paqueteId)) {
      throw new Error("incidenteId o paqueteId inválidos");
    }
    if (incidente.versionPaquete !== undefined && !RE_VERSION_PAQUETE.test(incidente.versionPaquete)) {
      throw new Error("versionPaquete inválida en incidente inmune");
    }
    if (incidente.sha256Paquete !== undefined && !RE_SHA256_HEX.test(incidente.sha256Paquete)) {
      throw new Error("sha256Paquete inválido en incidente inmune");
    }
    if (typeof incidente.severidad !== "string" || !SEVERIDADES_INCIDENTE_SET.has(incidente.severidad)) {
      throw new Error(`severidad inválida en incidente inmune: ${String(incidente.severidad)}`);
    }
    if (typeof incidente.bloqueante !== "boolean") {
      throw new Error("bloqueante debe ser booleano en incidente inmune");
    }
    if (typeof incidente.motivo !== "string" || incidente.motivo.trim().length < 3 || incidente.motivo.length > 400) {
      throw new Error("motivo de incidente inmune obligatorio (3..400 chars)");
    }
    if (incidente.registradoEn !== undefined && (typeof incidente.registradoEn !== "string" || !Number.isFinite(Date.parse(incidente.registradoEn)))) {
      throw new Error("registradoEn inválido en incidente inmune");
    }
    this.incidentesInmunes.push({
      ...incidente,
      motivo: incidente.motivo.trim(),
      registradoEn: incidente.registradoEn ?? this.ahora().toISOString(),
    });
  }

  /** Verifica fail-closed una atestación `in-toto Statement v1` firmada con Ed25519 y la incorpora al registro. */
  registrarReciboInToto(reciboCrudo: unknown): ResultadoRegistroReciboInToto {
    const rechazar = (codigo: CodigoRechazoReciboInToto, motivo: string): ResultadoRegistroReciboInToto => ({
      ok: false,
      codigo,
      motivo,
    });

    if (!reciboCrudo || typeof reciboCrudo !== "object" || Array.isArray(reciboCrudo)) {
      return rechazar("ESTRUCTURA_INVALIDA", "recibo in-toto nulo o malformado");
    }
    const errProto = auditarSinPrototipoReputacion(reciboCrudo, "reciboInToto");
    if (errProto) return rechazar("PROTOTYPE_POLLUTION", errProto);

    const clavesTop = new Set(["statement", "selloStatementSha256", "firma"]);
    for (const k of Object.getOwnPropertyNames(reciboCrudo)) {
      if (!clavesTop.has(k)) return rechazar("ESTRUCTURA_INVALIDA", `campo inesperado en recibo in-toto: ${k}`);
    }

    const r = reciboCrudo as Partial<ReciboInTotoFirmadoEd25519>;
    if (
      !r.statement ||
      typeof r.statement !== "object" ||
      Array.isArray(r.statement) ||
      typeof r.selloStatementSha256 !== "string" ||
      !RE_SHA256_HEX.test(r.selloStatementSha256) ||
      !r.firma ||
      typeof r.firma !== "object" ||
      r.firma.algoritmo !== "ed25519" ||
      typeof r.firma.keyId !== "string" ||
      typeof r.firma.valorBase64Url !== "string" ||
      !RE_BASE64URL_SIG.test(r.firma.valorBase64Url)
    ) {
      return rechazar("ESTRUCTURA_INVALIDA", "envoltorio in-toto o firma Ed25519 incompletos");
    }

    const clavesFirma = new Set(["algoritmo", "keyId", "valorBase64Url"]);
    for (const k of Object.getOwnPropertyNames(r.firma)) {
      if (!clavesFirma.has(k)) return rechazar("ESTRUCTURA_INVALIDA", `campo inesperado en firma: ${k}`);
    }
    const clavesSt = new Set(["_type", "subject", "predicateType", "predicate"]);
    for (const k of Object.getOwnPropertyNames(r.statement)) {
      if (!clavesSt.has(k)) return rechazar("ESTRUCTURA_INVALIDA", `campo inesperado en statement in-toto: ${k}`);
    }

    const st = r.statement as Partial<StatementInTotoEjecucionTiendaV1>;
    if (
      st._type !== IN_TOTO_STATEMENT_V1_TYPE ||
      st.predicateType !== ESME_EJECUCION_TIENDA_PREDICATE_TYPE ||
      !Array.isArray(st.subject) ||
      st.subject.length !== 1 ||
      !st.predicate ||
      typeof st.predicate !== "object" ||
      Array.isArray(st.predicate)
    ) {
      return rechazar("ESTRUCTURA_INVALIDA", "statement in-toto v1 inválido (_type/subject/predicateType)");
    }

    const clavesPred = new Set([
      "idRecibo",
      "nonce",
      "paqueteId",
      "versionPaquete",
      "autorPaqueteId",
      "autorKeyId",
      "emisorId",
      "organizacionEmisor",
      "keyId",
      "exito",
      "costePorResultadoComprobadoUSD",
      "duracionMs",
      "ejecutadoEn",
      "entornoVerificado",
      "selloEvidenciaSha256",
    ]);
    for (const k of Object.getOwnPropertyNames(st.predicate)) {
      if (!clavesPred.has(k)) return rechazar("ESTRUCTURA_INVALIDA", `campo inesperado en predicate in-toto: ${k}`);
    }

    const subj = st.subject[0];
    const p = st.predicate as Partial<PredicadoEjecucionTiendaV1>;
    if (
      !subj ||
      typeof subj !== "object" ||
      Array.isArray(subj) ||
      Object.getOwnPropertyNames(subj).some((k) => k !== "name" && k !== "digest") ||
      typeof subj.name !== "string" ||
      !subj.digest ||
      typeof subj.digest !== "object" ||
      Array.isArray(subj.digest) ||
      Object.getOwnPropertyNames(subj.digest).some((k) => k !== "sha256") ||
      typeof subj.digest.sha256 !== "string" ||
      !RE_SHA256_HEX.test(subj.digest.sha256) ||
      typeof p.idRecibo !== "string" ||
      !RE_ID_SEGURO.test(p.idRecibo) ||
      typeof p.nonce !== "string" ||
      !RE_NONCE_HEX.test(p.nonce) ||
      typeof p.paqueteId !== "string" ||
      !RE_PAQUETE_ID.test(p.paqueteId) ||
      typeof p.versionPaquete !== "string" ||
      !RE_VERSION_PAQUETE.test(p.versionPaquete) ||
      typeof p.autorPaqueteId !== "string" ||
      !RE_ID_SEGURO.test(p.autorPaqueteId) ||
      (p.autorKeyId !== undefined && (typeof p.autorKeyId !== "string" || !RE_ID_SEGURO.test(p.autorKeyId))) ||
      typeof p.emisorId !== "string" ||
      !RE_ID_SEGURO.test(p.emisorId) ||
      (p.organizacionEmisor !== undefined && (typeof p.organizacionEmisor !== "string" || !RE_ID_SEGURO.test(p.organizacionEmisor))) ||
      typeof p.keyId !== "string" ||
      p.keyId !== r.firma.keyId ||
      typeof p.exito !== "boolean" ||
      typeof p.duracionMs !== "number" ||
      !Number.isFinite(p.duracionMs) ||
      p.duracionMs < 0 ||
      typeof p.ejecutadoEn !== "string" ||
      typeof p.entornoVerificado !== "boolean" ||
      typeof p.selloEvidenciaSha256 !== "string" ||
      !RE_SHA256_HEX.test(p.selloEvidenciaSha256)
    ) {
      return rechazar("ESTRUCTURA_INVALIDA", "campos obligatorios del predicado in-toto inválidos");
    }

    if (subj.name !== `${p.paqueteId}@${p.versionPaquete}`) {
      return rechazar("ESTRUCTURA_INVALIDA", `subject.name (${subj.name}) no coincide con ${p.paqueteId}@${p.versionPaquete}`);
    }
    if (
      p.costePorResultadoComprobadoUSD !== null &&
      (typeof p.costePorResultadoComprobadoUSD !== "number" ||
        !Number.isFinite(p.costePorResultadoComprobadoUSD) ||
        p.costePorResultadoComprobadoUSD < 0)
    ) {
      return rechazar("ESTRUCTURA_INVALIDA", "costePorResultadoComprobadoUSD debe ser null o finito >= 0");
    }
    if (p.entornoVerificado !== true) {
      return rechazar("ENTORNO_NO_VERIFICADO", "solo se aceptan atestaciones de ejecuciones reales con entornoVerificado=true");
    }

    // 1. Validación temporal (no NaN, sin deriva futura abusiva)
    const ejecMs = Date.parse(p.ejecutadoEn);
    if (!Number.isFinite(ejecMs) || ejecMs > this.ahora().getTime() + MAX_DERIVA_FUTURA_RECIBO_MS) {
      return rechazar("FECHA_INVALIDA", `ejecutadoEn inválido o en el futuro (${p.ejecutadoEn})`);
    }

    // 2. Bloqueo Anti-Replay por idRecibo, nonce, selloStatementSha256 o evidencia repetida sobre el mismo paquete
    const claveMapa = claveInternaPaquete(p.paqueteId, p.versionPaquete, subj.digest.sha256);
    const claveEvidencia = `${claveMapa}::${p.selloEvidenciaSha256}`;
    if (
      this.idsConsumidos.has(p.idRecibo) ||
      this.noncesConsumidos.has(p.nonce) ||
      this.sellosConsumidos.has(r.selloStatementSha256) ||
      this.evidenciasConsumidasPorPaquete.has(claveEvidencia)
    ) {
      return rechazar("REPLAY_DETECTADO", `recibo o evidencia «${p.idRecibo}» ya fue procesado (bloqueo anti-replay)`);
    }

    // 3. Verificación de emisor confiable activo (no revocado) y llave Ed25519 fijada
    const emisor = this.emisores.get(p.keyId);
    if (!emisor || !emisor.activo || this.llavesRevocadas.has(p.keyId) || emisor.emisorId !== p.emisorId) {
      return rechazar("EMISOR_NO_CONFIABLE", `emisor «${p.emisorId}» (keyId=${p.keyId}) no es confiable o fue revocado`);
    }
    if (
      emisor.organizacion !== undefined &&
      p.organizacionEmisor !== undefined &&
      p.organizacionEmisor.trim().toLowerCase() !== emisor.organizacion.trim().toLowerCase()
    ) {
      return rechazar(
        "AUTO_CALIFICACION_SYBIL",
        `organizacionEmisor declarada («${p.organizacionEmisor}») no coincide con la organización fijada del emisor («${emisor.organizacion}»)`,
      );
    }
    const keyIdReal = calcularKeyIdReputacionEd25519(emisor.clavePublicaPem);
    if (
      keyIdReal.length !== p.keyId.length ||
      !timingSafeEqual(Buffer.from(keyIdReal, "utf8"), Buffer.from(p.keyId, "utf8"))
    ) {
      return rechazar("EMISOR_NO_CONFIABLE", "keyId no coincide con la llave pública Ed25519 fijada");
    }

    // 4. Recalcular sello SHA-256 canónico y verificar firma Ed25519
    const canon = jsonCanonico(r.statement);
    const selloEsperado = sha256Hex(canon);
    if (
      selloEsperado.length !== r.selloStatementSha256.length ||
      !timingSafeEqual(Buffer.from(selloEsperado, "utf8"), Buffer.from(r.selloStatementSha256, "utf8"))
    ) {
      return rechazar("SELLO_ALTERADO", "selloStatementSha256 no coincide con el statement in-toto canónico");
    }
    if (this.sellosConsumidos.has(selloEsperado)) {
      return rechazar("REPLAY_DETECTADO", "statement in-toto duplicado (bloqueo anti-replay)");
    }

    let firmaOk = false;
    try {
      const sigBuf = Buffer.from(r.firma.valorBase64Url, "base64url");
      if (sigBuf.byteLength === 64) {
        firmaOk = ed25519Verify(
          null,
          payloadFirmaInToto(selloEsperado, canon),
          createPublicKey(emisor.clavePublicaPem),
          sigBuf,
        );
      }
    } catch {
      firmaOk = false;
    }
    if (!firmaOk) {
      return rechazar("FIRMA_INVALIDA", "firma Ed25519 sobre atestación in-toto inválida o manipulada");
    }

    // 5. Bloqueo Anti-Sybil de Auto-Calificación (por ID de autor, keyId, organización o autor fijado del paquete)
    const autorRegistrado = this.autoresConocidosPaquete.get(p.paqueteId);
    const autorRealId = autorRegistrado?.autorId ?? p.autorPaqueteId;
    const autorRealKeyId = autorRegistrado?.autorKeyId ?? p.autorKeyId;
    const emNorm = p.emisorId.trim().toLowerCase();
    const orgNorm = (emisor.organizacion ?? p.organizacionEmisor ?? "").trim().toLowerCase();
    const autorNorm = autorRealId.trim().toLowerCase();
    const autorDeclNorm = p.autorPaqueteId.trim().toLowerCase();

    if (
      emNorm === autorNorm ||
      emNorm === autorDeclNorm ||
      (orgNorm.length > 0 && (orgNorm === autorNorm || orgNorm === autorDeclNorm)) ||
      (autorRealKeyId !== undefined && p.keyId === autorRealKeyId)
    ) {
      return rechazar(
        "AUTO_CALIFICACION_SYBIL",
        `bloqueo anti-Sybil: el autor «${autorRealId}» (o su llave/organización) no puede auto-calificar su propio paquete «${p.paqueteId}»`,
      );
    }
    if (autorRegistrado && autorDeclNorm !== autorNorm) {
      return rechazar(
        "AUTO_CALIFICACION_SYBIL",
        `autorPaqueteId declarado («${p.autorPaqueteId}») contradice al autor fijado del paquete («${autorRegistrado.autorId}»)`,
      );
    }

    // 6. Tope de recibos por emisor y paquete (evita inundación por un único emisor)
    const claveVisible = `${p.paqueteId}@${p.versionPaquete}#${subj.digest.sha256}`;
    const entradaMapa = this.recibosPorPaquete.get(claveMapa) ?? {
      paqueteId: p.paqueteId,
      versionPaquete: p.versionPaquete,
      sha256Paquete: subj.digest.sha256,
      recibos: [],
    };
    const aportesEmisor = entradaMapa.recibos.filter((x) => x.emisorKeyId === p.keyId || x.recibo.statement.predicate.emisorId === p.emisorId).length;
    if (aportesEmisor >= this.maxRecibosPorEmisor) {
      return rechazar(
        "TOPE_EMISOR_EXCEDIDO",
        `emisor «${p.emisorId}» alcanzó el máximo de ${this.maxRecibosPorEmisor} recibos para «${p.paqueteId}@${p.versionPaquete}»`,
      );
    }

    // 7. Registro atómico, fijación de autoría y marcado anti-replay (incluyendo selloEvidenciaSha256 por paquete)
    if (!autorRegistrado) {
      this.autoresConocidosPaquete.set(p.paqueteId, {
        autorId: p.autorPaqueteId,
        ...(p.autorKeyId ? { autorKeyId: p.autorKeyId } : {}),
      });
    }
    this.idsConsumidos.add(p.idRecibo);
    this.noncesConsumidos.add(p.nonce);
    this.sellosConsumidos.add(selloEsperado);
    this.evidenciasConsumidasPorPaquete.add(claveEvidencia);
    entradaMapa.recibos.push({
      recibo: structuredClone(r as ReciboInTotoFirmadoEd25519),
      emisorKeyId: p.keyId,
    });
    this.recibosPorPaquete.set(claveMapa, entradaMapa);

    return {
      ok: true,
      idRecibo: p.idRecibo,
      paqueteClave: claveVisible,
      selloStatementSha256: selloEsperado,
    };
  }

  private evaluarInmunidadPaquete(
    paqueteId: string,
    versionPaquete: string,
    sha256Paquete: string,
  ): { readonly descalificado: boolean; readonly penalizacion: number; readonly alertas: readonly string[] } {
    const alertas: string[] = [];
    let descalificado = false;
    let penalizacion = 0;

    // 1. Incidentes explícitos registrados
    for (const inc of this.incidentesInmunes) {
      const coincidePaquete = inc.paqueteId === paqueteId && (inc.versionPaquete === undefined || inc.versionPaquete === versionPaquete);
      const coincideSha = inc.sha256Paquete !== undefined && inc.sha256Paquete === sha256Paquete;
      if (!coincidePaquete && !coincideSha) continue;

      alertas.push(`[${inc.severidad}] ${inc.incidenteId}: ${inc.motivo}`);
      if (inc.bloqueante || inc.severidad === "critica" || inc.severidad === "alta") {
        descalificado = true;
      } else if (inc.severidad === "media") {
        penalizacion += 0.25;
      } else {
        penalizacion += 0.1;
      }
    }

    // 2. Consulta en vivo a `SistemaInmuneColectivo` (si conectado)
    if (this.sistemaInmune) {
      const resInmune = this.sistemaInmune.evaluarContraVacunas({
        paquete: paqueteId,
        version: versionPaquete,
        sha256Paquete,
      });
      if (resInmune.inmunizado) {
        for (const c of resInmune.coincidencias) {
          alertas.push(`[vacuna:${c.severidad}/${c.accion}] ${c.vacunaId}: ${c.motivoCoincidencia}`);
          if (resInmune.bloquear || c.severidad === "critica" || c.severidad === "alta") {
            descalificado = true;
          } else if (c.severidad === "media") {
            penalizacion += 0.25;
          } else {
            penalizacion += 0.1;
          }
        }
      }
    }

    return {
      descalificado,
      penalizacion: Math.min(1, penalizacion),
      alertas,
    };
  }

  /** Calcula la reputación criptográfica auditable de un paquete@versión#sha256 concreto. */
  calcularReputacionPaquete(
    paqueteId: string,
    versionPaquete: string,
    sha256Paquete: string,
  ): ReputacionPaqueteInToto {
    const claveMapa = claveInternaPaquete(paqueteId, versionPaquete, sha256Paquete);
    const lista = this.recibosPorPaquete.get(claveMapa)?.recibos ?? [];
    // Excluir recibos de emisores revocados posteriormente
    const vigentes = lista.filter((x) => {
      const em = this.emisores.get(x.emisorKeyId);
      return Boolean(em && em.activo && !this.llavesRevocadas.has(x.emisorKeyId));
    });

    const total = vigentes.length;
    const exitos = vigentes.filter((x) => x.recibo.statement.predicate.exito).length;
    // Agrupar emisores ÚNICAMENTE por la organización registrada en el emisor confiable (jamás por `organizacionEmisor` autodeclarada)
    // o por `emisorKeyId`, garantizando que una sola llave Ed25519 jamás aporte > 1 al quórum.
    const emisoresUnicos = new Set(
      vigentes.map((x) => {
        const em = this.emisores.get(x.emisorKeyId);
        const orgRegistrada = (em?.organizacion ?? "").trim().toLowerCase();
        return orgRegistrada ? `org:${orgRegistrada}` : `key:${x.emisorKeyId}`;
      }),
    );
    const costesExito = vigentes
      .filter((x) => x.recibo.statement.predicate.exito && x.recibo.statement.predicate.costePorResultadoComprobadoUSD !== null)
      .map((x) => x.recibo.statement.predicate.costePorResultadoComprobadoUSD!);

    const wilson = intervaloWilson(exitos, total);
    const inmune = this.evaluarInmunidadPaquete(paqueteId, versionPaquete, sha256Paquete);
    const cumpleQuorum = emisoresUnicos.size >= this.quorumMinimo && total > 0;
    const autorPaqueteId =
      this.autoresConocidosPaquete.get(paqueteId)?.autorId ??
      vigentes[0]?.recibo.statement.predicate.autorPaqueteId ??
      "desconocido";

    let estadoReputacion: EstadoReputacionPaquete;
    let cotaWilsonRanking: number;
    let elegibleTienda: boolean;

    if (inmune.descalificado) {
      estadoReputacion = "descalificado-inmune";
      cotaWilsonRanking = 0;
      elegibleTienda = false;
    } else if (total === 0) {
      estadoReputacion = "sin-datos";
      cotaWilsonRanking = 0;
      elegibleTienda = false;
    } else if (!cumpleQuorum) {
      estadoReputacion = "sin-quorum";
      cotaWilsonRanking = 0;
      elegibleTienda = false;
    } else {
      estadoReputacion = "verificado";
      cotaWilsonRanking = Math.max(0, Number((wilson.bajo - inmune.penalizacion).toFixed(6)));
      elegibleTienda = true;
    }

    return {
      paqueteId,
      versionPaquete,
      sha256Paquete,
      autorPaqueteId,
      estadoReputacion,
      elegibleTienda,
      totalEjecucionesVerificadas: total,
      exitosVerificados: exitos,
      tasaExitoObservada: total === 0 ? null : exitos / total,
      intervaloWilson95: wilson,
      cotaWilson95: wilson.bajo,
      cotaWilsonRanking,
      medianaCostePorResultadoUSD: calcularMediana(costesExito),
      emisoresIndependientes: emisoresUnicos.size,
      quorumMinimoRequerido: this.quorumMinimo,
      cumpleQuorum,
      incidentesInmunesActivos: inmune.alertas,
      penalizacionInmune: inmune.penalizacion,
      descalificadoPorInmunidad: inmune.descalificado,
    };
  }

  /**
   * Ordena deterministamente el catálogo de la Tienda por **Cota Wilson 95 % (`in-toto`)** y mediana de coste por resultado:
   *  1. Paquetes elegibles (0 descalificación inmune + quórum independiente cumplido) primero.
   *  2. Mayor `cotaWilsonRanking` (p. ej. 95/100 vence siempre a 1/1).
   *  3. Menor `medianaCostePorResultadoUSD`.
   *  4. Mayor volumen de ejecuciones verificadas y desempate UTF-16 determinista.
   */
  generarRankingTienda(): RankingReputacionTienda {
    const entradas: ReputacionPaqueteInToto[] = [];
    for (const entry of this.recibosPorPaquete.values()) {
      entradas.push(this.calcularReputacionPaquete(entry.paqueteId, entry.versionPaquete, entry.sha256Paquete));
    }

    entradas.sort((a, b) => {
      if (a.descalificadoPorInmunidad !== b.descalificadoPorInmunidad) {
        return a.descalificadoPorInmunidad ? 1 : -1;
      }
      if (a.elegibleTienda !== b.elegibleTienda) {
        return a.elegibleTienda ? -1 : 1;
      }
      if (b.cotaWilsonRanking !== a.cotaWilsonRanking) {
        return b.cotaWilsonRanking - a.cotaWilsonRanking;
      }
      const ca = a.medianaCostePorResultadoUSD ?? Number.POSITIVE_INFINITY;
      const cb = b.medianaCostePorResultadoUSD ?? Number.POSITIVE_INFINITY;
      if (ca !== cb) return ca - cb;
      if (b.totalEjecucionesVerificadas !== a.totalEjecucionesVerificadas) {
        return b.totalEjecucionesVerificadas - a.totalEjecucionesVerificadas;
      }
      return (
        cmpUtf16(a.paqueteId, b.paqueteId) ||
        cmpUtf16(a.versionPaquete, b.versionPaquete) ||
        cmpUtf16(a.sha256Paquete, b.sha256Paquete)
      );
    });

    const base: Omit<RankingReputacionTienda, "selloSha256"> = {
      version: 1,
      generadoEn: this.ahora().toISOString(),
      quorumMinimoEmisores: this.quorumMinimo,
      entradas,
    };
    return { ...base, selloSha256: sha256Hex(jsonCanonico(base)) };
  }
}

/** Verifica criptográficamente el sello SHA-256 de un `RankingReputacionTienda`. */
export function verificarSelloRankingReputacion(
  ranking: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!ranking || typeof ranking !== "object" || Array.isArray(ranking)) {
    return { valido: false, motivo: "ranking nulo o malformado" };
  }
  const errProto = auditarSinPrototipoReputacion(ranking, "ranking");
  if (errProto) return { valido: false, motivo: errProto };
  const r = ranking as Partial<RankingReputacionTienda>;
  if (
    r.version !== 1 ||
    typeof r.generadoEn !== "string" ||
    !Number.isFinite(Date.parse(r.generadoEn)) ||
    !Number.isInteger(r.quorumMinimoEmisores) ||
    (r.quorumMinimoEmisores ?? 0) < 1 ||
    !Array.isArray(r.entradas) ||
    typeof r.selloSha256 !== "string" ||
    !RE_SHA256_HEX.test(r.selloSha256)
  ) {
    return { valido: false, motivo: "campos de ranking inválidos" };
  }
  for (const e of r.entradas) {
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      return { valido: false, motivo: "entrada de ranking nula o malformada" };
    }
    if (
      typeof e.estadoReputacion !== "string" ||
      !ESTADOS_REPUTACION_SET.has(e.estadoReputacion) ||
      typeof e.elegibleTienda !== "boolean" ||
      typeof e.cumpleQuorum !== "boolean" ||
      typeof e.descalificadoPorInmunidad !== "boolean" ||
      typeof e.cotaWilsonRanking !== "number" ||
      !Number.isFinite(e.cotaWilsonRanking) ||
      e.cotaWilsonRanking < 0 ||
      e.cotaWilsonRanking > 1 ||
      typeof e.cotaWilson95 !== "number" ||
      !Number.isFinite(e.cotaWilson95) ||
      e.cotaWilson95 < 0 ||
      e.cotaWilson95 > 1 ||
      !Number.isInteger(e.emisoresIndependientes) ||
      e.emisoresIndependientes < 0
    ) {
      return { valido: false, motivo: `entrada de ranking con campos inválidos (${String(e.paqueteId)})` };
    }
    if (e.descalificadoPorInmunidad) {
      if (e.estadoReputacion !== "descalificado-inmune" || e.elegibleTienda !== false || e.cotaWilsonRanking !== 0) {
        return { valido: false, motivo: `entrada descalificada por inmunidad inconsistente (${e.paqueteId})` };
      }
    }
    if (e.estadoReputacion === "descalificado-inmune" || e.estadoReputacion === "sin-quorum" || e.estadoReputacion === "sin-datos") {
      if (e.elegibleTienda !== false || e.cotaWilsonRanking !== 0) {
        return { valido: false, motivo: `entrada en estado «${e.estadoReputacion}» no puede ser elegible ni tener cota > 0 (${e.paqueteId})` };
      }
    }
    if (e.estadoReputacion === "verificado") {
      if (
        e.cumpleQuorum !== true ||
        e.descalificadoPorInmunidad !== false ||
        e.elegibleTienda !== true ||
        e.emisoresIndependientes < (r.quorumMinimoEmisores ?? 1)
      ) {
        return { valido: false, motivo: `entrada «verificado» viola requisitos de quórum o inmunidad (${e.paqueteId})` };
      }
    }
  }
  const { selloSha256, ...base } = r as RankingReputacionTienda;
  if (sha256Hex(jsonCanonico(base)) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del ranking de reputación no coincide" };
  }
  return { valido: true };
}

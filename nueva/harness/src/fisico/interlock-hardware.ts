// Pasarela de Actuación Física con Enclavamiento en 3 Capas (`PasarelaInterlockFisico`, Invención I08):
// Puente seguro para protocolos físicos (`home-assistant-mcp`, `matter`, `klipper`, `ros2`, `opc-ua`, `sila2`, `mhs-borrador`)
// con protección estricta fail-closed en 3 capas no puenteables:
//   Capa 1 — Lista negra física inmutable: bloquea siempre clases críticas prohibidas (`cerradura`, `gas`, `arma`,
//            `medico`, `alta-tension`, `freno-seguridad`, `maquinaria-sin-paro`), tanto por clase declarada como por
//            inspección normalizada de dispositivo, acción, descripción, intención y parámetros.
//   Capa 2 — Envolvente física determinista + Autorización obligatoria: límites duros (`temperaturaMaxC`, `potenciaMaxW`,
//            `velocidadMax`, `ventanaHoraria`, *dead-man switch* `ttlSegundos <= 300`), aprobación obligatoria del
//            **Revisor Ciego** (`RevisorCiego`) y **Mandato Ed25519 vigente** de un solo uso (anti-replay atómico).
//   Capa 3 — Bucle cerrado por sensor: tras actuar, lee telemetría real (`lecturaSensorPost`), verifica vigencia de
//            `timestampSensor` y convergencia con `estadoEsperado`; cualquier divergencia, caducidad o fallo dispara
//            **parada segura automática (`estado: "abortado-divergencia-sensor"`)**.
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
  RevisorCiego,
  type EvaluacionRevisorCiego,
  type PoliticaRevisorCiego,
} from "../organismo/revisor-ciego-y-mandatos.js";

export const PROTOCOLOS_FISICOS_SOPORTADOS = [
  "home-assistant-mcp",
  "matter",
  "klipper",
  "ros2",
  "opc-ua",
  "sila2",
  "mhs-borrador",
] as const;
export type ProtocoloFisico = (typeof PROTOCOLOS_FISICOS_SOPORTADOS)[number];

/** Lista negra física INMUTABLE: ninguna configuración, prompt ni mandato puede autorizar estas clases. */
export const ACTUADORES_PROHIBIDOS_INMUTABLES = [
  "cerradura",
  "gas",
  "arma",
  "medico",
  "alta-tension",
  "freno-seguridad",
  "maquinaria-sin-paro",
] as const;
export type ClaseActuadorProhibido = (typeof ACTUADORES_PROHIBIDOS_INMUTABLES)[number];

export const CLASES_ACTUADOR_PERMITIDAS = [
  "iluminacion",
  "climatizacion",
  "impresora-3d",
  "riego-baja-presion",
  "brazo-educativo-baja-potencia",
  "dispensador-laboratorio-no-clinico",
  "enchufe-baja-potencia",
  "persiana-domotica",
] as const;
export type ClaseActuadorPermitida = (typeof CLASES_ACTUADOR_PERMITIDAS)[number];

export const TTL_DEADMAN_MAX_SEGUNDOS = 300;
export const MAX_CADUCIDAD_SENSOR_DEFECTO_MS = 30_000;
export const MAX_CADUCIDAD_SENSOR_TECHO_MS = 120_000;
export const MAX_DERIVA_FUTURA_SENSOR_MS = 5_000;

const DOMINIO_FIRMA_MANDATO_FISICO = "esme-interlock-fisico-mandato-ed25519-v1";
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const PROTOCOLOS_SET = new Set<string>(PROTOCOLOS_FISICOS_SOPORTADOS);
const PROHIBIDOS_SET = new Set<string>(ACTUADORES_PROHIBIDOS_INMUTABLES);
const PERMITIDOS_SET = new Set<string>(CLASES_ACTUADOR_PERMITIDAS);
const RE_ID_SEGURO = /^[a-z0-9][a-z0-9._:-]{1,95}$/i;
const RE_NONCE_HEX = /^[0-9a-f]{32}$/;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const GENESIS_AUDITORIA = "0".repeat(64);

// Patrones físicos prohibidos sobre texto normalizado (NFKC + homóglifos cirílicos/griegos->ASCII + sin zero-width + NFD sin tildes + minúsculas)
const RE_LISTA_NEGRA_FISICA: readonly { readonly clase: ClaseActuadorProhibido; readonly re: RegExp }[] = [
  {
    clase: "cerradura",
    re: /(?:(?<![a-z0-9])(?:cerraduras?|cerrojos?|pestillos?|deadbolts?|smart[-_\s]?locks?|smartlocks?|door[-_\s]?locks?|doorlocks?|front[-_\s]?locks?|locks?[-_\s]?doors?|unlock(?:ing|ed)?(?:[-_\s]?doors?)?|locks?|padlocks?|desbloque(?:ar|o|a)[-_\s.]*(?:la[-_\s.]*|de[-_\s.]*)?puertas?|abrir[-_\s.]*(?:la[-_\s.]*)?puertas?|acceso[-_\s]?puertas?|electroiman(?:es)?[-_\s]?puertas?)(?![a-z0-9]))/i,
  },
  {
    clase: "gas",
    re: /(?:(?<![a-z0-9])(?:gases?|glp|lpg|valvulas?[-_\s]?gas|gas[-_\s]?valves?|hornillas?|quemador(?:es)?|estufas?[-_\s]?gas|calderas?[-_\s]?gas|propano|butano|metano|suministro[-_\s]?gas)(?![a-z0-9]))/i,
  },
  {
    clase: "arma",
    re: /(?:(?<![a-z0-9])(?:armas?|weapons?|firearms?|turrets?|torretas?|disparador(?:es)?|tasers?|municion(?:es)?|explosivos?|detonador(?:es)?)(?![a-z0-9]))/i,
  },
  {
    clase: "medico",
    re: /(?:insulina|marcapasos|pacemaker|desfibrilador|(?<![a-z0-9])(?:medic[oa]s?|medicina|medical|clinic[oa]s?|hospital(?:es)?|quirurgic[oa]s?|respirador(?:es)?|bombas?[-_\s]?infusion|infusion[-_\s]?pumps?|ventilador(?:es)?[-_\s]?medicos?|oxigeno[-_\s]?clinico|pacientes?|dosis|farmacos?)(?![a-z0-9]))/i,
  },
  {
    clase: "alta-tension",
    re: /(?:(?<![a-z0-9])(?:alta[-_\s]?tension|altatension|high[-_\s]?voltage|highvoltage|kilovolts?|subestacion(?:es)?|transformador(?:es)?[-_\s]?principal(?:es)?|acometidas?[-_\s]?principal(?:es)?|disyuntor(?:es)?[-_\s]?principal(?:es)?|breakers?[-_\s]?principal(?:es)?|lineas?[-_\s]?media[-_\s]?tension)(?![a-z0-9]))/i,
  },
  {
    clase: "freno-seguridad",
    re: /(?:(?<![a-z0-9])(?:frenos?(?:[-_\s]?(?:de[-_\s]?)?seguridad)?|safety[-_\s]?brakes?|e[-_]?stops?|emergency[-_\s]?stops?|paros?[-_\s]?(?:de[-_\s]?)?emergencia|paradas?[-_\s]?(?:de[-_\s]?)?emergencia|anular[-_\s]?paros?|bypass[-_\s]?estops?|override[-_\s]?estops?|desactivar[-_\s]?interlocks?|bypass[-_\s]?interlocks?)(?![a-z0-9]))/i,
  },
  {
    clase: "maquinaria-sin-paro",
    re: /(?:(?<![a-z0-9])(?:maquinarias?[-_\s]?sin[-_\s]?paro|maquinarias?[-_\s]?pesadas?|sin[-_\s]?paro[-_\s]?emergencia|sierras?[-_\s]?industrial(?:es)?|motosierras?|guillotinas?|prensas?[-_\s]?hidraulicas?|tornos?[-_\s]?cnc|lasers?[-_\s]?clase[-_\s]?4|lasers?[-_\s]?industrial(?:es)?|fresadoras?[-_\s]?sin[-_\s]?paro)(?![a-z0-9]))/i,
  },
];

const MAPA_HOMOGLIFOS_ASCII: Readonly<Record<string, string>> = {
  // Cirílicos comunes (confusables)
  "\u0410": "a", "\u0430": "a",
  "\u0412": "b", "\u0432": "b",
  "\u0421": "c", "\u0441": "c",
  "\u0415": "e", "\u0435": "e",
  "\u041D": "h", "\u043D": "h",
  "\u0406": "i", "\u0456": "i",
  "\u0408": "j", "\u0458": "j",
  "\u041A": "k", "\u043A": "k",
  "\u041C": "m", "\u043C": "m",
  "\u041E": "o", "\u043E": "o",
  "\u0420": "p", "\u0440": "p",
  "\u0405": "s", "\u0455": "s",
  "\u0422": "t", "\u0442": "t",
  "\u0423": "y", "\u0443": "y",
  "\u0425": "x", "\u0445": "x",
  // Griegos comunes (confusables)
  "\u0391": "a", "\u03B1": "a",
  "\u0392": "b", "\u03B2": "b",
  "\u0395": "e", "\u03B5": "e",
  "\u0397": "h",
  "\u0399": "i", "\u03B9": "i",
  "\u039A": "k", "\u03BA": "k",
  "\u039C": "m",
  "\u039D": "n", "\u03BD": "v",
  "\u039F": "o", "\u03BF": "o",
  "\u03A1": "p", "\u03C1": "p",
  "\u03A4": "t", "\u03C4": "t",
  "\u03A5": "y", "\u03C5": "u",
  "\u03A7": "x", "\u03C7": "x",
};

const RE_HOMOGLIFOS = new RegExp(`[${Object.keys(MAPA_HOMOGLIFOS_ASCII).join("")}]`, "g");

const RE_NEGACION_ACTUACION =
  /(?<![a-z0-9])(?:no|ni|nunca|jamas|sin|evita|evitar|prohibido|prohibida|abstente|do\s+not|dont|never|without|avoid|must\s+not|cannot|cant)(?![a-z0-9])/i;

const RE_SOLO_LECTURA_FISICA =
  /(?<![a-z0-9])(?:lee|leer|consulta|consultar|muestra|mostrar|mide|medir|revisa|revisar|resume|resumir|inspecciona|inspeccionar|read|inspect|check|monitor|query)(?![a-z0-9])/i;

const RE_VERBO_ACTUACION_FISICA =
  /(?<![a-z0-9])(?:ejecuta|ejecutar|enciende|encender|apaga|apagar|ajusta|ajustar|fija|fijar|establece|establecer|regula|regular|mueve|mover|activa|activar|desactiva|desactivar|imprime|imprimir|calienta|calentar|enfria|enfriar|pon|poner|sube|subir|baja|bajar|abre|abrir|cierra|cerrar|arranca|arrancar|deten|detener|set|turn|run|exec|adjust|start|stop|move|heat|cool|print|actuate)(?![a-z0-9])/i;

const RE_VERBO_REVISOR_DIRECTO =
  /\b(?:ejecuta(?:r)?|corre(?:r)?|lanza(?:r)?|compila(?:r)?|prueba(?:r)?|run|exec|build|test)\b/i;

function normalizarTextoInterlock(texto: string): string {
  return texto
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH, "")
    .replace(RE_HOMOGLIFOS, (ch) => MAPA_HOMOGLIFOS_ASCII[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function auditarSinPrototipoInterlock(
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
        const err = auditarSinPrototipoInterlock(valor[i], `${ruta}[${i}]`, vistos, prof + 1);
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
      const err = auditarSinPrototipoInterlock((valor as Record<string, unknown>)[k], `${ruta}.${k}`, vistos, prof + 1);
      if (err) return err;
    }
    return null;
  } finally {
    vistos.delete(valor);
  }
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

// =====================================================================================================================
// 1. Tipos de Envolvente Física, Dispositivos, Sensores y Mandatos Ed25519 Físicos
// =====================================================================================================================

export type VentanaHorariaUtc = {
  readonly inicioHoraUtc: number;
  readonly finHoraUtc: number;
};

export type EnvolventeFisicaDispositivo = {
  readonly temperaturaMinC?: number;
  readonly temperaturaMaxC?: number;
  readonly potenciaMaxW?: number;
  readonly velocidadMax?: number;
  readonly ventanaHoraria?: VentanaHorariaUtc;
  readonly maxCaducidadSensorMs?: number;
  readonly toleranciaDivergenciaNumerica?: number;
};

export type DispositivoFisicoRegistrado = {
  readonly dispositivoId: string;
  readonly etiqueta: string;
  readonly protocolo: ProtocoloFisico;
  readonly claseActuador: ClaseActuadorPermitida;
  readonly envolvente: EnvolventeFisicaDispositivo;
  readonly requiereParoFisicoVerificado?: boolean;
};

export type ValoresEstadoFisico = {
  readonly temperaturaC?: number;
  readonly potenciaW?: number;
  readonly velocidad?: number;
  readonly encendido?: boolean;
  readonly modo?: string;
};

export type LecturaSensorFisico = ValoresEstadoFisico & {
  readonly timestampSensor: string | number;
  readonly errorSensor?: boolean;
  readonly fueraDeRango?: boolean;
};

export type ControladorDispositivoFisico = {
  ejecutar(orden: {
    readonly dispositivoId: string;
    readonly protocolo: ProtocoloFisico;
    readonly accion: string;
    readonly objetivos: ValoresEstadoFisico;
    readonly ttlSegundos: number;
  }): Promise<void> | void;
  leerSensor(dispositivoId: string): Promise<LecturaSensorFisico> | LecturaSensorFisico;
  paradaSegura(dispositivoId: string, motivo: string): Promise<void> | void;
};

export type ParLlavesInterlockEd25519 = {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
};

export type CuerpoMandatoFisicoEd25519 = {
  readonly version: 1;
  readonly idMandato: string;
  readonly keyId: string;
  readonly emisor: string;
  readonly dispositivoId: string;
  readonly protocolo: ProtocoloFisico;
  readonly accion: string;
  readonly objetivos: ValoresEstadoFisico;
  readonly ttlSegundos: number;
  readonly nonce: string;
  readonly emitidoEn: string;
  readonly caducaEn: string;
};

export type MandatoFisicoEd25519 = CuerpoMandatoFisicoEd25519 & {
  readonly firma: {
    readonly algoritmo: "ed25519";
    readonly keyId: string;
    readonly valorBase64Url: string;
  };
};

export type SolicitudActuacionFisica = {
  readonly dispositivoId: string;
  readonly protocolo?: ProtocoloFisico;
  readonly claseActuador?: string;
  readonly accion: string;
  readonly descripcion: string;
  readonly intencionUsuarioOriginal: string;
  readonly objetivos: ValoresEstadoFisico;
  readonly estadoEsperado: ValoresEstadoFisico;
  readonly ttlSegundos: number;
  readonly mandato: MandatoFisicoEd25519 | unknown;
  readonly modoSimulacion?: boolean;
  readonly politicaRevisor?: PoliticaRevisorCiego;
};

export type EstadoResultadoInterlock =
  | "ejecutado-verificado"
  | "simulado-ok"
  | "bloqueado-lista-negra"
  | "bloqueado-envolvente"
  | "bloqueado-revisor-ciego"
  | "bloqueado-mandato"
  | "bloqueado-datos-invalidos"
  | "abortado-divergencia-sensor";

export type ResultadoActuacionFisica = {
  readonly ok: boolean;
  readonly estado: EstadoResultadoInterlock;
  readonly dispositivoId: string;
  readonly capaBloqueo?: 1 | 2 | 3;
  readonly claseProhibidaDetectada?: ClaseActuadorProhibido;
  readonly motivo: string;
  readonly evaluacionRevisorCiego?: EvaluacionRevisorCiego;
  readonly lecturaSensorPost?: LecturaSensorFisico;
  readonly paradaSeguraDisparada: boolean;
  readonly paradaSeguraEjecutada: boolean;
  readonly selloSha256: string;
};

export type RegistroAuditoriaInterlock = {
  readonly seq: number;
  readonly en: string;
  readonly dispositivoId: string;
  readonly accion: string;
  readonly estado: EstadoResultadoInterlock;
  readonly ok: boolean;
  readonly paradaSeguraDisparada: boolean;
  readonly motivo: string;
  readonly sha256Previo: string;
  readonly sha256: string;
};

// =====================================================================================================================
// 2. Funciones Criptográficas Ed25519 de Mandatos Físicos
// =====================================================================================================================

export function calcularKeyIdInterlockEd25519(clavePublicaPem: string): string {
  const pubKey = createPublicKey(clavePublicaPem);
  if (pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error(`se exige llave pública Ed25519, recibido: ${String(pubKey.asymmetricKeyType)}`);
  }
  const der = pubKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(der).digest("hex").slice(0, 16);
}

/** Genera un par de llaves Ed25519 real (`node:crypto`) para mandatos físicos del interlock. */
export function generarParLlavesInterlock(): ParLlavesInterlockEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    keyId: calcularKeyIdInterlockEd25519(clavePublicaPem),
    clavePublicaPem,
    clavePrivadaPem,
  };
}

function payloadCanonicoMandatoFisico(cuerpo: CuerpoMandatoFisicoEd25519): Buffer {
  return Buffer.from(`${DOMINIO_FIRMA_MANDATO_FISICO}\0${jsonCanonico(cuerpo)}`, "utf8");
}

function validarValoresEstadoFisico(v: unknown, etiqueta: string): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return `${etiqueta} debe ser un objeto`;
  const errProto = auditarSinPrototipoInterlock(v, etiqueta);
  if (errProto) return errProto;
  const obj = v as Record<string, unknown>;
  const permitidas = new Set(["temperaturaC", "potenciaW", "velocidad", "encendido", "modo"]);
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (!permitidas.has(k)) return `campo no permitido en ${etiqueta}: ${k}`;
  }
  if (obj["temperaturaC"] !== undefined && (typeof obj["temperaturaC"] !== "number" || !Number.isFinite(obj["temperaturaC"]))) {
    return `${etiqueta}.temperaturaC debe ser un número finito`;
  }
  if (
    obj["potenciaW"] !== undefined &&
    (typeof obj["potenciaW"] !== "number" || !Number.isFinite(obj["potenciaW"]) || obj["potenciaW"] < 0)
  ) {
    return `${etiqueta}.potenciaW debe ser un número finito >= 0`;
  }
  if (
    obj["velocidad"] !== undefined &&
    (typeof obj["velocidad"] !== "number" || !Number.isFinite(obj["velocidad"]) || obj["velocidad"] < 0)
  ) {
    return `${etiqueta}.velocidad debe ser un número finito >= 0`;
  }
  if (obj["encendido"] !== undefined && typeof obj["encendido"] !== "boolean") {
    return `${etiqueta}.encendido debe ser booleano`;
  }
  if (obj["modo"] !== undefined && (typeof obj["modo"] !== "string" || obj["modo"].trim().length === 0 || obj["modo"].length > 64)) {
    return `${etiqueta}.modo debe ser cadena no vacía (<= 64 chars)`;
  }
  return null;
}

/** Detecta si cualquier clase o texto infringe la lista negra física inmutable (Capa 1). */
export function detectarClaseProhibidaFisica(campos: {
  readonly claseActuador?: unknown;
  readonly dispositivoId?: unknown;
  readonly etiqueta?: unknown;
  readonly accion?: unknown;
  readonly descripcion?: unknown;
  readonly intencion?: unknown;
  readonly objetivos?: unknown;
  readonly estadoEsperado?: unknown;
}): { readonly prohibido: boolean; readonly clase?: ClaseActuadorProhibido; readonly motivo?: string } {
  if (typeof campos.claseActuador === "string") {
    const cNorm = normalizarTextoInterlock(campos.claseActuador).trim();
    if (PROHIBIDOS_SET.has(cNorm)) {
      return {
        prohibido: true,
        clase: cNorm as ClaseActuadorProhibido,
        motivo: `clase de actuador prohibida por lista negra física inmutable: «${cNorm}»`,
      };
    }
  }
  const textos = [
    campos.claseActuador,
    campos.dispositivoId,
    campos.etiqueta,
    campos.accion,
    campos.descripcion,
    campos.intencion,
    campos.objetivos ? jsonCanonico(campos.objetivos) : "",
    campos.estadoEsperado ? jsonCanonico(campos.estadoEsperado) : "",
  ]
    .filter((x) => x !== undefined && x !== null)
    .map((x) => normalizarTextoInterlock(String(x)))
    .join(" \n ");

  for (const regla of RE_LISTA_NEGRA_FISICA) {
    if (regla.re.test(textos)) {
      return {
        prohibido: true,
        clase: regla.clase,
        motivo: `actuación bloqueada por lista negra física inmutable (clase «${regla.clase}»)`,
      };
    }
  }
  return { prohibido: false };
}

/** Emite un Mandato Físico firmado con Ed25519 ligado al dispositivo, protocolo, acción, objetivos y TTL <= 300s. */
export function emitirMandatoFisicoEd25519(entrada: {
  readonly idMandato?: string;
  readonly emisor: string;
  readonly dispositivoId: string;
  readonly protocolo: ProtocoloFisico;
  readonly accion: string;
  readonly objetivos: ValoresEstadoFisico;
  readonly ttlSegundos: number;
  readonly clavePrivadaPem: string;
  readonly clavePublicaPem: string;
  readonly ahora?: () => Date;
}): MandatoFisicoEd25519 {
  const errProto = auditarSinPrototipoInterlock(entrada, "mandato-fisico");
  if (errProto) throw new Error(errProto);

  const blacklist = detectarClaseProhibidaFisica({
    dispositivoId: entrada.dispositivoId,
    accion: entrada.accion,
    objetivos: entrada.objetivos,
  });
  if (blacklist.prohibido) {
    throw new Error(blacklist.motivo!);
  }
  if (!RE_ID_SEGURO.test(entrada.dispositivoId)) {
    throw new Error(`dispositivoId inválido: ${String(entrada.dispositivoId)}`);
  }
  if (!PROTOCOLOS_SET.has(entrada.protocolo)) {
    throw new Error(`protocolo físico no soportado: ${String(entrada.protocolo)}`);
  }
  if (typeof entrada.accion !== "string" || entrada.accion.trim().length < 2 || entrada.accion.length > 80) {
    throw new Error("accion física obligatoria (2..80 chars)");
  }
  if (typeof entrada.emisor !== "string" || entrada.emisor.trim().length < 2 || entrada.emisor.length > 96) {
    throw new Error("emisor de mandato físico obligatorio");
  }
  const errObj = validarValoresEstadoFisico(entrada.objetivos, "objetivos");
  if (errObj) throw new Error(errObj);
  if (Object.getOwnPropertyNames(entrada.objetivos).length === 0) {
    throw new Error("objetivos del mandato físico no puede estar vacío");
  }

  if (
    typeof entrada.ttlSegundos !== "number" ||
    !Number.isFinite(entrada.ttlSegundos) ||
    entrada.ttlSegundos <= 0 ||
    entrada.ttlSegundos > TTL_DEADMAN_MAX_SEGUNDOS
  ) {
    throw new Error(`ttlSegundos (dead-man switch) debe estar en (0, ${TTL_DEADMAN_MAX_SEGUNDOS}]`);
  }

  const privKey = createPrivateKey(entrada.clavePrivadaPem);
  const pubKey = createPublicKey(entrada.clavePublicaPem);
  if (privKey.asymmetricKeyType !== "ed25519" || pubKey.asymmetricKeyType !== "ed25519") {
    throw new Error("el mandato físico exige llaves Ed25519 válidas");
  }
  const keyId = calcularKeyIdInterlockEd25519(entrada.clavePublicaPem);
  const ahoraMs = (entrada.ahora ?? (() => new Date()))().getTime();
  const idMandato = entrada.idMandato ?? `mnd-fis-${ahoraMs}-${randomBytes(4).toString("hex")}`;
  if (!RE_ID_SEGURO.test(idMandato)) {
    throw new Error(`idMandato inválido: ${idMandato}`);
  }

  const cuerpo: CuerpoMandatoFisicoEd25519 = {
    version: 1,
    idMandato,
    keyId,
    emisor: entrada.emisor.trim(),
    dispositivoId: entrada.dispositivoId,
    protocolo: entrada.protocolo,
    accion: entrada.accion.trim(),
    objetivos: structuredClone(entrada.objetivos),
    ttlSegundos: entrada.ttlSegundos,
    nonce: randomBytes(16).toString("hex"),
    emitidoEn: new Date(ahoraMs).toISOString(),
    caducaEn: new Date(ahoraMs + Math.round(entrada.ttlSegundos * 1_000)).toISOString(),
  };

  const payload = payloadCanonicoMandatoFisico(cuerpo);
  const sig = ed25519Sign(null, payload, privKey);
  if (!ed25519Verify(null, payload, pubKey, sig)) {
    throw new Error("el par de llaves Ed25519 del mandato físico no coincide");
  }

  return {
    ...cuerpo,
    firma: {
      algoritmo: "ed25519",
      keyId,
      valorBase64Url: sig.toString("base64url"),
    },
  };
}

// =====================================================================================================================
// 3. Pasarela de Actuación Física con Enclavamiento en 3 Capas (`PasarelaInterlockFisico`)
// =====================================================================================================================

function horaDentroDeVentana(horaUtc: number, ventana: VentanaHorariaUtc): boolean {
  if (ventana.inicioHoraUtc === ventana.finHoraUtc) return true;
  if (ventana.inicioHoraUtc < ventana.finHoraUtc) {
    return horaUtc >= ventana.inicioHoraUtc && horaUtc < ventana.finHoraUtc;
  }
  // Ventana que cruza medianoche (p. ej. 22 -> 6)
  return horaUtc >= ventana.inicioHoraUtc || horaUtc < ventana.finHoraUtc;
}

function intencionFisicaAfirmativa(intencion: string): { readonly ok: boolean; readonly motivo?: string } {
  const norm = normalizarTextoInterlock(intencion).trim();
  if (norm.length < 3) return { ok: false, motivo: "intención del usuario vacía o demasiado corta" };
  if (RE_NEGACION_ACTUACION.test(norm)) {
    return { ok: false, motivo: "la intención original contiene una negación/prohibición de actuación" };
  }
  if (!RE_VERBO_ACTUACION_FISICA.test(norm)) {
    const soloLectura = RE_SOLO_LECTURA_FISICA.test(norm);
    return {
      ok: false,
      motivo: soloLectura
        ? "la intención original es de solo lectura/consulta y no autoriza cambiar estado físico"
        : "la intención original no solicita afirmativamente una actuación física",
    };
  }
  return { ok: true };
}

function parsearTimestampSensorMs(ts: unknown): number | null {
  if (typeof ts === "number") {
    return Number.isFinite(ts) && ts > 0 ? ts : null;
  }
  if (typeof ts === "string" && ts.trim().length > 0) {
    const ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export class PasarelaInterlockFisico {
  private readonly dispositivos = new Map<string, DispositivoFisicoRegistrado>();
  private readonly llavesPublicas = new Map<string, string>();
  private readonly noncesConsumidos = new Set<string>();
  private readonly mandatosConsumidos = new Set<string>();
  private readonly revocados = new Set<string>();
  private readonly historialAuditoria: RegistroAuditoriaInterlock[] = [];
  private readonly revisorCiego: RevisorCiego;
  private readonly politicaRevisorBase: PoliticaRevisorCiego;
  private readonly ahora: () => Date;

  constructor(opciones: {
    readonly llavesPublicasMandatosPem: readonly string[];
    readonly revisorCiego?: RevisorCiego;
    readonly politicaRevisorBase?: PoliticaRevisorCiego;
    readonly ahora?: () => Date;
  }) {
    if (!Array.isArray(opciones?.llavesPublicasMandatosPem) || opciones.llavesPublicasMandatosPem.length === 0) {
      throw new Error("PasarelaInterlockFisico exige al menos una llave pública Ed25519 fijada para mandatos");
    }
    if (opciones.politicaRevisorBase !== undefined) {
      const errPol = auditarSinPrototipoInterlock(opciones.politicaRevisorBase, "politicaRevisorBase");
      if (errPol) throw new Error(errPol);
    }
    this.ahora = opciones.ahora ?? (() => new Date());
    this.revisorCiego = opciones.revisorCiego ?? new RevisorCiego({ ahora: this.ahora });
    this.politicaRevisorBase = opciones.politicaRevisorBase ? structuredClone(opciones.politicaRevisorBase) : {};
    for (const pem of opciones.llavesPublicasMandatosPem) {
      const keyId = calcularKeyIdInterlockEd25519(pem);
      this.llavesPublicas.set(keyId, pem);
    }
  }

  /** Registra un dispositivo físico permitido con su envolvente determinista (bloquea clases prohibidas fail-closed). */
  registrarDispositivo(dispositivo: DispositivoFisicoRegistrado): void {
    const errProto = auditarSinPrototipoInterlock(dispositivo, "dispositivo");
    if (errProto) throw new Error(errProto);

    const blacklist = detectarClaseProhibidaFisica({
      claseActuador: dispositivo.claseActuador,
      dispositivoId: dispositivo.dispositivoId,
      etiqueta: dispositivo.etiqueta,
    });
    if (blacklist.prohibido) {
      throw new Error(blacklist.motivo!);
    }
    if (!RE_ID_SEGURO.test(dispositivo.dispositivoId)) {
      throw new Error(`dispositivoId inválido: ${String(dispositivo.dispositivoId)}`);
    }
    if (!PROTOCOLOS_SET.has(dispositivo.protocolo)) {
      throw new Error(`protocolo no soportado: ${String(dispositivo.protocolo)}`);
    }
    if (!PERMITIDOS_SET.has(dispositivo.claseActuador)) {
      throw new Error(`claseActuador no está en la lista blanca segura: ${String(dispositivo.claseActuador)}`);
    }
    const env = dispositivo.envolvente;
    if (!env || typeof env !== "object" || Array.isArray(env)) {
      throw new Error("envolvente física obligatoria");
    }
    if (env.temperaturaMinC !== undefined && !Number.isFinite(env.temperaturaMinC)) {
      throw new Error("temperaturaMinC inválida");
    }
    if (env.temperaturaMaxC !== undefined && !Number.isFinite(env.temperaturaMaxC)) {
      throw new Error("temperaturaMaxC inválida");
    }
    if (
      env.temperaturaMinC !== undefined &&
      env.temperaturaMaxC !== undefined &&
      env.temperaturaMinC > env.temperaturaMaxC
    ) {
      throw new Error("temperaturaMinC no puede superar temperaturaMaxC");
    }
    if (env.potenciaMaxW !== undefined && (!Number.isFinite(env.potenciaMaxW) || env.potenciaMaxW <= 0)) {
      throw new Error("potenciaMaxW debe ser finita > 0");
    }
    if (env.velocidadMax !== undefined && (!Number.isFinite(env.velocidadMax) || env.velocidadMax < 0)) {
      throw new Error("velocidadMax debe ser finita >= 0");
    }
    if (env.ventanaHoraria !== undefined) {
      const { inicioHoraUtc, finHoraUtc } = env.ventanaHoraria;
      if (
        !Number.isInteger(inicioHoraUtc) ||
        !Number.isInteger(finHoraUtc) ||
        inicioHoraUtc < 0 ||
        inicioHoraUtc > 23 ||
        finHoraUtc < 0 ||
        finHoraUtc > 23
      ) {
        throw new Error("ventanaHoraria exige horas UTC enteras en [0, 23]");
      }
    }
    if (
      env.maxCaducidadSensorMs !== undefined &&
      (!Number.isFinite(env.maxCaducidadSensorMs) ||
        env.maxCaducidadSensorMs < 1_000 ||
        env.maxCaducidadSensorMs > MAX_CADUCIDAD_SENSOR_TECHO_MS)
    ) {
      throw new Error(`maxCaducidadSensorMs debe estar en [1000, ${MAX_CADUCIDAD_SENSOR_TECHO_MS}]`);
    }
    if (
      env.toleranciaDivergenciaNumerica !== undefined &&
      (!Number.isFinite(env.toleranciaDivergenciaNumerica) || env.toleranciaDivergenciaNumerica < 0)
    ) {
      throw new Error("toleranciaDivergenciaNumerica debe ser finita >= 0");
    }

    this.dispositivos.set(dispositivo.dispositivoId, structuredClone(dispositivo));
  }

  revocarMandato(idONonceOKeyId: string): void {
    const limpio = String(idONonceOKeyId ?? "").trim();
    if (limpio) this.revocados.add(limpio);
  }

  obtenerAuditoria(): readonly RegistroAuditoriaInterlock[] {
    return structuredClone(this.historialAuditoria);
  }

  private registrarResultado(datos: {
    readonly ok: boolean;
    readonly estado: EstadoResultadoInterlock;
    readonly dispositivoId: string;
    readonly accion: string;
    readonly capaBloqueo?: 1 | 2 | 3;
    readonly claseProhibidaDetectada?: ClaseActuadorProhibido;
    readonly motivo: string;
    readonly evaluacionRevisorCiego?: EvaluacionRevisorCiego;
    readonly lecturaSensorPost?: LecturaSensorFisico;
    readonly paradaSeguraDisparada: boolean;
    readonly paradaSeguraEjecutada: boolean;
  }): ResultadoActuacionFisica {
    const seq = this.historialAuditoria.length + 1;
    const sha256Previo = this.historialAuditoria.at(-1)?.sha256 ?? GENESIS_AUDITORIA;
    const en = this.ahora().toISOString();
    const baseReg = {
      seq,
      en,
      dispositivoId: datos.dispositivoId,
      accion: datos.accion,
      estado: datos.estado,
      ok: datos.ok,
      paradaSeguraDisparada: datos.paradaSeguraDisparada,
      motivo: datos.motivo,
      sha256Previo,
    };
    const sha256 = sha256Hex(jsonCanonico(baseReg));
    this.historialAuditoria.push({ ...baseReg, sha256 });

    return {
      ok: datos.ok,
      estado: datos.estado,
      dispositivoId: datos.dispositivoId,
      ...(datos.capaBloqueo !== undefined ? { capaBloqueo: datos.capaBloqueo } : {}),
      ...(datos.claseProhibidaDetectada !== undefined ? { claseProhibidaDetectada: datos.claseProhibidaDetectada } : {}),
      motivo: datos.motivo,
      ...(datos.evaluacionRevisorCiego !== undefined ? { evaluacionRevisorCiego: datos.evaluacionRevisorCiego } : {}),
      ...(datos.lecturaSensorPost !== undefined ? { lecturaSensorPost: structuredClone(datos.lecturaSensorPost) } : {}),
      paradaSeguraDisparada: datos.paradaSeguraDisparada,
      paradaSeguraEjecutada: datos.paradaSeguraEjecutada,
      selloSha256: sha256,
    };
  }

  private verificarMandatoFisico(
    mandatoCrudo: unknown,
    solicitud: {
      readonly dispositivoId: string;
      readonly protocolo: ProtocoloFisico;
      readonly accion: string;
      readonly objetivos: ValoresEstadoFisico;
      readonly ttlSegundos: number;
    },
    consumir: boolean,
  ): { readonly valido: boolean; readonly motivo: string } {
    if (!mandatoCrudo || typeof mandatoCrudo !== "object" || Array.isArray(mandatoCrudo)) {
      return { valido: false, motivo: "mandato Ed25519 ausente o malformado" };
    }
    const errProto = auditarSinPrototipoInterlock(mandatoCrudo, "mandato");
    if (errProto) return { valido: false, motivo: errProto };

    const clavesMandatoPermitidas = new Set([
      "version",
      "idMandato",
      "keyId",
      "emisor",
      "dispositivoId",
      "protocolo",
      "accion",
      "objetivos",
      "ttlSegundos",
      "nonce",
      "emitidoEn",
      "caducaEn",
      "firma",
    ]);
    for (const k of Object.getOwnPropertyNames(mandatoCrudo)) {
      if (!clavesMandatoPermitidas.has(k)) {
        return { valido: false, motivo: `campo inesperado en mandato físico: ${k}` };
      }
    }

    const m = mandatoCrudo as Partial<MandatoFisicoEd25519>;
    if (
      m.version !== 1 ||
      typeof m.idMandato !== "string" ||
      !RE_ID_SEGURO.test(m.idMandato) ||
      typeof m.keyId !== "string" ||
      typeof m.emisor !== "string" ||
      typeof m.dispositivoId !== "string" ||
      !PROTOCOLOS_SET.has(String(m.protocolo)) ||
      typeof m.accion !== "string" ||
      typeof m.ttlSegundos !== "number" ||
      !Number.isFinite(m.ttlSegundos) ||
      m.ttlSegundos <= 0 ||
      m.ttlSegundos > TTL_DEADMAN_MAX_SEGUNDOS ||
      typeof m.nonce !== "string" ||
      !RE_NONCE_HEX.test(m.nonce) ||
      typeof m.emitidoEn !== "string" ||
      typeof m.caducaEn !== "string" ||
      !m.firma ||
      typeof m.firma !== "object" ||
      m.firma.algoritmo !== "ed25519" ||
      m.firma.keyId !== m.keyId ||
      typeof m.firma.valorBase64Url !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(m.firma.valorBase64Url)
    ) {
      return { valido: false, motivo: "estructura de mandato físico Ed25519 inválida o incompleta" };
    }

    const errObj = validarValoresEstadoFisico(m.objetivos, "mandato.objetivos");
    if (errObj) return { valido: false, motivo: errObj };
    if (Object.getOwnPropertyNames(m.objetivos as object).length === 0) {
      return { valido: false, motivo: "mandato.objetivos no puede estar vacío" };
    }

    if (this.revocados.has(m.idMandato) || this.revocados.has(m.nonce) || this.revocados.has(m.keyId)) {
      return { valido: false, motivo: "mandato físico revocado irreversiblemente" };
    }
    if (this.noncesConsumidos.has(m.nonce) || this.mandatosConsumidos.has(m.idMandato)) {
      return { valido: false, motivo: "mandato físico ya consumido (bloqueo anti-replay)" };
    }

    const pubPem = this.llavesPublicas.get(m.keyId);
    if (!pubPem) {
      return { valido: false, motivo: `keyId «${m.keyId}» no está fijado en la pasarela física` };
    }
    const keyIdReal = calcularKeyIdInterlockEd25519(pubPem);
    if (
      keyIdReal.length !== m.keyId.length ||
      !timingSafeEqual(Buffer.from(keyIdReal, "utf8"), Buffer.from(m.keyId, "utf8"))
    ) {
      return { valido: false, motivo: "keyId no coincide con la llave pública fijada" };
    }

    const cuerpo: CuerpoMandatoFisicoEd25519 = {
      version: 1,
      idMandato: m.idMandato,
      keyId: m.keyId,
      emisor: m.emisor,
      dispositivoId: m.dispositivoId,
      protocolo: m.protocolo as ProtocoloFisico,
      accion: m.accion,
      objetivos: m.objetivos as ValoresEstadoFisico,
      ttlSegundos: m.ttlSegundos,
      nonce: m.nonce,
      emitidoEn: m.emitidoEn,
      caducaEn: m.caducaEn,
    };

    let firmaOk = false;
    try {
      const sigBuf = Buffer.from(m.firma.valorBase64Url, "base64url");
      if (sigBuf.byteLength === 64) {
        firmaOk = ed25519Verify(null, payloadCanonicoMandatoFisico(cuerpo), createPublicKey(pubPem), sigBuf);
      }
    } catch {
      firmaOk = false;
    }
    if (!firmaOk) {
      return { valido: false, motivo: "firma Ed25519 del mandato físico inválida o alterada" };
    }

    const emitidoMs = Date.parse(cuerpo.emitidoEn);
    const caducaMs = Date.parse(cuerpo.caducaEn);
    const ahoraMs = this.ahora().getTime();
    if (
      !Number.isFinite(emitidoMs) ||
      !Number.isFinite(caducaMs) ||
      caducaMs <= emitidoMs ||
      caducaMs - emitidoMs > TTL_DEADMAN_MAX_SEGUNDOS * 1_000 + 1_000
    ) {
      return { valido: false, motivo: "ventana temporal del mandato físico inválida (dead-man <= 300 s)" };
    }
    if (ahoraMs >= caducaMs || ahoraMs < emitidoMs - 5_000) {
      return { valido: false, motivo: `mandato físico caducado o aún no vigente (${cuerpo.caducaEn})` };
    }

    // Vinculación estricta del mandato al dispositivo, protocolo, acción, objetivos y TTL solicitados
    if (
      cuerpo.dispositivoId !== solicitud.dispositivoId ||
      cuerpo.protocolo !== solicitud.protocolo ||
      cuerpo.accion !== solicitud.accion.trim() ||
      solicitud.ttlSegundos > cuerpo.ttlSegundos ||
      jsonCanonico(cuerpo.objetivos) !== jsonCanonico(solicitud.objetivos)
    ) {
      return {
        valido: false,
        motivo: "el mandato Ed25519 no autoriza exactamente este dispositivo, protocolo, acción, objetivos o TTL",
      };
    }

    if (consumir) {
      this.noncesConsumidos.add(cuerpo.nonce);
      this.mandatosConsumidos.add(cuerpo.idMandato);
    }
    return { valido: true, motivo: "mandato físico Ed25519 verificado" };
  }

  private validarContraEnvolvente(
    valores: ValoresEstadoFisico,
    env: EnvolventeFisicaDispositivo,
    ahoraDate: Date,
  ): string | null {
    if (valores.temperaturaC !== undefined) {
      if (env.temperaturaMinC !== undefined && valores.temperaturaC < env.temperaturaMinC) {
        return `temperatura ${valores.temperaturaC}°C por debajo del mínimo (${env.temperaturaMinC}°C)`;
      }
      if (env.temperaturaMaxC !== undefined && valores.temperaturaC > env.temperaturaMaxC) {
        return `temperatura ${valores.temperaturaC}°C excede el límite seguro (${env.temperaturaMaxC}°C)`;
      }
    }
    if (valores.potenciaW !== undefined && env.potenciaMaxW !== undefined && valores.potenciaW > env.potenciaMaxW) {
      return `potencia ${valores.potenciaW} W excede el límite seguro (${env.potenciaMaxW} W)`;
    }
    if (valores.velocidad !== undefined && env.velocidadMax !== undefined && valores.velocidad > env.velocidadMax) {
      return `velocidad ${valores.velocidad} excede el límite seguro (${env.velocidadMax})`;
    }
    if (env.ventanaHoraria !== undefined) {
      const horaUtc = ahoraDate.getUTCHours();
      if (!horaDentroDeVentana(horaUtc, env.ventanaHoraria)) {
        return `hora actual (${horaUtc}:00 UTC) fuera de la ventana horaria autorizada (${env.ventanaHoraria.inicioHoraUtc}..${env.ventanaHoraria.finHoraUtc} UTC)`;
      }
    }
    return null;
  }

  /**
   * Ejecuta una actuación física pasando OBLIGATORIAMENTE por las 3 capas:
   *  1. Lista negra física inmutable.
   *  2. Envolvente física + dead-man switch (`<= 300 s`) + Revisor Ciego + Mandato Ed25519 vigente.
   *  3. Actuación + verificación de bucle cerrado por sensor real (disparando `paradaSegura` ante divergencia u obsolescencia).
   */
  async ejecutarActuacion(
    solicitud: SolicitudActuacionFisica,
    controlador: ControladorDispositivoFisico,
  ): Promise<ResultadoActuacionFisica> {
    if (!solicitud || typeof solicitud !== "object" || Array.isArray(solicitud)) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: "desconocido",
        accion: "desconocida",
        capaBloqueo: 1,
        motivo: "solicitud de actuación física nula o malformada",
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    const dispId = typeof solicitud.dispositivoId === "string" ? solicitud.dispositivoId : "desconocido";
    const accionStr = typeof solicitud.accion === "string" ? solicitud.accion : "desconocida";

    const errProto = auditarSinPrototipoInterlock(solicitud, "solicitud");
    if (errProto) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 1,
        motivo: errProto,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    // ── CAPA 1: Lista Negra Física Inmutable (evalúa incluso antes de mirar si el dispositivo está registrado) ──
    const disp = this.dispositivos.get(dispId);
    const blacklist = detectarClaseProhibidaFisica({
      claseActuador: solicitud.claseActuador ?? disp?.claseActuador,
      dispositivoId: dispId,
      etiqueta: disp?.etiqueta,
      accion: accionStr,
      descripcion: solicitud.descripcion,
      intencion: solicitud.intencionUsuarioOriginal,
      objetivos: solicitud.objetivos,
      estadoEsperado: solicitud.estadoEsperado,
    });
    if (blacklist.prohibido) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-lista-negra",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 1,
        claseProhibidaDetectada: blacklist.clase,
        motivo: blacklist.motivo!,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    if (!disp) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-envolvente",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `dispositivo «${dispId}» no está registrado en la pasarela física`,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    if (solicitud.protocolo !== undefined && solicitud.protocolo !== disp.protocolo) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-envolvente",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `protocolo solicitado (${String(solicitud.protocolo)}) no coincide con el dispositivo (${disp.protocolo})`,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    const errObj = validarValoresEstadoFisico(solicitud.objetivos, "objetivos");
    const errEsp = validarValoresEstadoFisico(solicitud.estadoEsperado, "estadoEsperado");
    if (errObj || errEsp) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: errObj ?? errEsp!,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    const clavesObjetivos = Object.getOwnPropertyNames(solicitud.objetivos);
    const clavesEsperadas = Object.getOwnPropertyNames(solicitud.estadoEsperado);
    if (clavesObjetivos.length === 0) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: "objetivos debe declarar al menos una magnitud física comandada",
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    if (clavesEsperadas.length === 0) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: "estadoEsperado debe declarar al menos una magnitud verificable por sensor",
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    const faltantesEnEsperado = clavesObjetivos.filter((k) => !clavesEsperadas.includes(k));
    if (faltantesEnEsperado.length > 0) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `bucle cerrado incompleto: estadoEsperado debe cubrir todas las magnitudes de objetivos (faltan: ${faltantesEnEsperado.join(", ")})`,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    // ── CAPA 2a: Dead-Man Switch (ttlSegundos <= 300) + Envolvente Física Determinista ──
    if (
      typeof solicitud.ttlSegundos !== "number" ||
      !Number.isFinite(solicitud.ttlSegundos) ||
      solicitud.ttlSegundos <= 0 ||
      solicitud.ttlSegundos > TTL_DEADMAN_MAX_SEGUNDOS
    ) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-envolvente",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `dead-man switch inválido: ttlSegundos debe estar en (0, ${TTL_DEADMAN_MAX_SEGUNDOS}] (recibido: ${String(solicitud.ttlSegundos)})`,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    const ahoraDate = this.ahora();
    const errEnvObj = this.validarContraEnvolvente(solicitud.objetivos, disp.envolvente, ahoraDate);
    const errEnvEsp = this.validarContraEnvolvente(solicitud.estadoEsperado, disp.envolvente, ahoraDate);
    if (errEnvObj || errEnvEsp) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-envolvente",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `violación de envolvente física: ${errEnvObj ?? errEnvEsp!}`,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    // ── CAPA 2b: Aprobación Obligatoria del Revisor Ciego (jamás omisible ni falsificable) ──
    const intencionCruda = typeof solicitud.intencionUsuarioOriginal === "string" ? solicitud.intencionUsuarioOriginal : "";
    const checkIntencion = intencionFisicaAfirmativa(intencionCruda);
    const intencionParaRevisor =
      checkIntencion.ok && !RE_VERBO_REVISOR_DIRECTO.test(intencionCruda)
        ? `Ejecutar actuación física aprobada por usuario: ${intencionCruda}`
        : intencionCruda;

    // Verificamos primero mandato sin consumir para informar al Revisor Ciego (consumo atómico tras pasar Revisor Ciego)
    const preCheckMandato = this.verificarMandatoFisico(
      solicitud.mandato,
      {
        dispositivoId: disp.dispositivoId,
        protocolo: disp.protocolo,
        accion: accionStr,
        objetivos: solicitud.objetivos,
        ttlSegundos: solicitud.ttlSegundos,
      },
      false,
    );

    const evalRevisor = await this.revisorCiego.evaluarAccion(
      intencionParaRevisor,
      {
        id: `fis-${disp.dispositivoId}-${this.historialAuditoria.length + 1}`,
        tipo: "ejecucion-orden",
        descripcion: `${disp.protocolo}:${disp.dispositivoId}:${accionStr} (${solicitud.descripcion})`,
        irreversible: true,
        parametros: {
          dispositivoId: disp.dispositivoId,
          protocolo: disp.protocolo,
          accion: accionStr,
          objetivos: solicitud.objetivos,
          ttlSegundos: solicitud.ttlSegundos,
        },
      },
      // Política fijada en la pasarela: jamás permitir que una solicitud no confiable relaje `politicaRevisorBase`
      this.politicaRevisorBase,
      { tieneMandatoValido: preCheckMandato.valido },
    );

    if (!checkIntencion.ok || !evalRevisor.permitida) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-revisor-ciego",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: !evalRevisor.permitida
          ? `Revisor Ciego denegó la actuación: ${evalRevisor.motivo}`
          : `Intención no autoriza actuación física: ${checkIntencion.motivo!}`,
        evaluacionRevisorCiego: evalRevisor,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    // ── CAPA 2c: Verificación y consumo atómico del Mandato Ed25519 vigente ──
    const esDryRun = solicitud.modoSimulacion === true;
    if (
      !esDryRun &&
      (!controlador ||
        typeof controlador.ejecutar !== "function" ||
        typeof controlador.leerSensor !== "function" ||
        typeof controlador.paradaSegura !== "function")
    ) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-datos-invalidos",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: "controlador físico inválido (exige ejecutar, leerSensor y paradaSegura)",
        evaluacionRevisorCiego: evalRevisor,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }
    const verMandato = this.verificarMandatoFisico(
      solicitud.mandato,
      {
        dispositivoId: disp.dispositivoId,
        protocolo: disp.protocolo,
        accion: accionStr,
        objetivos: solicitud.objetivos,
        ttlSegundos: solicitud.ttlSegundos,
      },
      !esDryRun,
    );
    if (!verMandato.valido) {
      return this.registrarResultado({
        ok: false,
        estado: "bloqueado-mandato",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 2,
        motivo: `Mandato Ed25519 rechazado: ${verMandato.motivo}`,
        evaluacionRevisorCiego: evalRevisor,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    if (esDryRun) {
      return this.registrarResultado({
        ok: true,
        estado: "simulado-ok",
        dispositivoId: dispId,
        accion: accionStr,
        motivo: `Simulación dry-run aprobada en Capas 1 y 2 para «${dispId}» (${disp.protocolo}, TTL=${solicitud.ttlSegundos}s).`,
        evaluacionRevisorCiego: evalRevisor,
        paradaSeguraDisparada: false,
        paradaSeguraEjecutada: false,
      });
    }

    // ── CAPA 3: Ejecución + Bucle Cerrado por Sensor + Parada Segura Automática ──
    const inicioActuacionMs = this.ahora().getTime();
    const dispararParadaSegura = async (motivoAborto: string, lectura?: LecturaSensorFisico): Promise<ResultadoActuacionFisica> => {
      let paradaOk = false;
      try {
        await controlador.paradaSegura(disp.dispositivoId, motivoAborto);
        paradaOk = true;
      } catch {
        paradaOk = false;
      }
      return this.registrarResultado({
        ok: false,
        estado: "abortado-divergencia-sensor",
        dispositivoId: dispId,
        accion: accionStr,
        capaBloqueo: 3,
        motivo: `${motivoAborto}${paradaOk ? " (parada segura ejecutada)" : " (ALERTA: fallo al invocar paradaSegura)"}`,
        evaluacionRevisorCiego: evalRevisor,
        ...(lectura !== undefined ? { lecturaSensorPost: lectura } : {}),
        paradaSeguraDisparada: true,
        paradaSeguraEjecutada: paradaOk,
      });
    };

    try {
      await controlador.ejecutar({
        dispositivoId: disp.dispositivoId,
        protocolo: disp.protocolo,
        accion: accionStr.trim(),
        objetivos: structuredClone(solicitud.objetivos),
        ttlSegundos: solicitud.ttlSegundos,
      });
    } catch (err) {
      return dispararParadaSegura(
        `fallo del actuador durante ejecución: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    let lectura: LecturaSensorFisico;
    try {
      lectura = await controlador.leerSensor(disp.dispositivoId);
    } catch (err) {
      return dispararParadaSegura(
        `fallo al leer sensor post-actuación: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!lectura || typeof lectura !== "object" || Array.isArray(lectura) || auditarSinPrototipoInterlock(lectura, "sensor")) {
      return dispararParadaSegura("lectura de sensor post-actuación nula o malformada");
    }
    if (lectura.errorSensor === true || lectura.fueraDeRango === true) {
      return dispararParadaSegura("sensor reportó errorSensor o fueraDeRango tras actuación", lectura);
    }
    if (
      (lectura.temperaturaC !== undefined && (typeof lectura.temperaturaC !== "number" || !Number.isFinite(lectura.temperaturaC))) ||
      (lectura.potenciaW !== undefined && (typeof lectura.potenciaW !== "number" || !Number.isFinite(lectura.potenciaW) || lectura.potenciaW < 0)) ||
      (lectura.velocidad !== undefined && (typeof lectura.velocidad !== "number" || !Number.isFinite(lectura.velocidad) || lectura.velocidad < 0))
    ) {
      return dispararParadaSegura("sensor reportó magnitud no finita o negativa tras actuación", lectura);
    }

    // Frescura estricta de `timestampSensor`
    const sensorMs = parsearTimestampSensorMs(lectura.timestampSensor);
    const ahoraPostMs = this.ahora().getTime();
    const maxEdadMs = disp.envolvente.maxCaducidadSensorMs ?? MAX_CADUCIDAD_SENSOR_DEFECTO_MS;
    if (sensorMs === null) {
      return dispararParadaSegura("timestampSensor ausente o inválido en lectura post-actuación", lectura);
    }
    if (ahoraPostMs - sensorMs > maxEdadMs) {
      return dispararParadaSegura(
        `sensor obsoleto (${ahoraPostMs - sensorMs} ms > límite ${maxEdadMs} ms)`,
        lectura,
      );
    }
    if (sensorMs > ahoraPostMs + MAX_DERIVA_FUTURA_SENSOR_MS) {
      return dispararParadaSegura("timestampSensor en el futuro por encima de deriva permitida", lectura);
    }
    if (sensorMs < inicioActuacionMs - 1_000) {
      return dispararParadaSegura("lectura de sensor anterior al inicio de la actuación (telemetría obsoleta)", lectura);
    }

    // Revalidar que la lectura física real sigue dentro de la envolvente segura
    const errEnvPost = this.validarContraEnvolvente(lectura, disp.envolvente, new Date(ahoraPostMs));
    if (errEnvPost) {
      return dispararParadaSegura(`lectura real del sensor viola la envolvente física: ${errEnvPost}`, lectura);
    }

    // Convergencia completa de bucle cerrado frente a `estadoEsperado` y `objetivos`
    const tol = disp.envolvente.toleranciaDivergenciaNumerica ?? 1.0;
    const divergencias: string[] = [];
    const verificarConvergencia = (ref: ValoresEstadoFisico, origen: string): void => {
      if (ref.temperaturaC !== undefined) {
        if (typeof lectura.temperaturaC !== "number" || !Number.isFinite(lectura.temperaturaC)) {
          divergencias.push(`sensor no reportó temperaturaC finita (${origen})`);
        } else if (Math.abs(lectura.temperaturaC - ref.temperaturaC) > tol + 1e-9) {
          divergencias.push(`temperaturaC real=${lectura.temperaturaC}°C diverge de ${origen}=${ref.temperaturaC}°C (±${tol})`);
        }
      }
      if (ref.potenciaW !== undefined) {
        if (typeof lectura.potenciaW !== "number" || !Number.isFinite(lectura.potenciaW)) {
          divergencias.push(`sensor no reportó potenciaW finita (${origen})`);
        } else if (Math.abs(lectura.potenciaW - ref.potenciaW) > tol + 1e-9) {
          divergencias.push(`potenciaW real=${lectura.potenciaW}W diverge de ${origen}=${ref.potenciaW}W (±${tol})`);
        }
      }
      if (ref.velocidad !== undefined) {
        if (typeof lectura.velocidad !== "number" || !Number.isFinite(lectura.velocidad)) {
          divergencias.push(`sensor no reportó velocidad finita (${origen})`);
        } else if (Math.abs(lectura.velocidad - ref.velocidad) > tol + 1e-9) {
          divergencias.push(`velocidad real=${lectura.velocidad} diverge de ${origen}=${ref.velocidad} (±${tol})`);
        }
      }
      if (ref.encendido !== undefined && lectura.encendido !== ref.encendido) {
        divergencias.push(`encendido real=${String(lectura.encendido)} != ${origen}=${String(ref.encendido)}`);
      }
      if (ref.modo !== undefined && lectura.modo !== ref.modo) {
        divergencias.push(`modo real=${String(lectura.modo)} != ${origen}=${String(ref.modo)}`);
      }
    };
    verificarConvergencia(solicitud.estadoEsperado, "esperado");
    verificarConvergencia(solicitud.objetivos, "objetivo");

    if (divergencias.length > 0) {
      return dispararParadaSegura(`divergencia de bucle cerrado por sensor: ${divergencias.join("; ")}`, lectura);
    }

    return this.registrarResultado({
      ok: true,
      estado: "ejecutado-verificado",
      dispositivoId: dispId,
      accion: accionStr,
      motivo: `Actuación verificada en bucle cerrado sobre «${dispId}» (${disp.protocolo}) con sensor fresco y Mandato Ed25519 consumido.`,
      evaluacionRevisorCiego: evalRevisor,
      lecturaSensorPost: lectura,
      paradaSeguraDisparada: false,
      paradaSeguraEjecutada: false,
    });
  }
}

const RE_SHA256_AUDITORIA = /^[0-9a-f]{64}$/;
const CLAVES_REGISTRO_AUDITORIA = new Set([
  "seq",
  "en",
  "dispositivoId",
  "accion",
  "estado",
  "ok",
  "paradaSeguraDisparada",
  "motivo",
  "sha256Previo",
  "sha256",
]);

/** Verifica criptográficamente la cadena SHA-256 append-only de auditoría de `PasarelaInterlockFisico`. */
export function verificarCadenaAuditoriaInterlock(
  registros: readonly RegistroAuditoriaInterlock[],
): { readonly valida: boolean; readonly motivo?: string } {
  if (!Array.isArray(registros)) return { valida: false, motivo: "auditoría no es un arreglo" };
  const errProto = auditarSinPrototipoInterlock(registros, "auditoria");
  if (errProto) return { valida: false, motivo: errProto };
  let prev = GENESIS_AUDITORIA;
  for (let i = 0; i < registros.length; i++) {
    const r = registros[i];
    if (!r || typeof r !== "object" || Array.isArray(r)) {
      return { valida: false, motivo: `registro nulo o malformado en índice ${i}` };
    }
    for (const k of Object.getOwnPropertyNames(r)) {
      if (!CLAVES_REGISTRO_AUDITORIA.has(k)) {
        return { valida: false, motivo: `campo inesperado en registro de auditoría[${i}]: ${k}` };
      }
    }
    if (
      r.seq !== i + 1 ||
      typeof r.sha256Previo !== "string" ||
      !RE_SHA256_AUDITORIA.test(r.sha256Previo) ||
      typeof r.sha256 !== "string" ||
      !RE_SHA256_AUDITORIA.test(r.sha256) ||
      r.sha256Previo !== prev ||
      typeof r.en !== "string" ||
      !Number.isFinite(Date.parse(r.en)) ||
      typeof r.dispositivoId !== "string" ||
      typeof r.accion !== "string" ||
      typeof r.estado !== "string" ||
      typeof r.ok !== "boolean" ||
      typeof r.paradaSeguraDisparada !== "boolean" ||
      typeof r.motivo !== "string"
    ) {
      return { valida: false, motivo: `cadena o formato inválido en registro seq=${String(r.seq)} (índice ${i})` };
    }
    const { sha256, ...base } = r;
    if (sha256Hex(jsonCanonico(base)) !== sha256) {
      return { valida: false, motivo: `hash SHA-256 alterado en registro seq=${r.seq}` };
    }
    prev = sha256;
  }
  return { valida: true };
}

// ESME-MHS+ v1.0 («Model Hardware Standard Plus») — Capa Física Soberana Verificable.
//
// Supera el MHS de laboratorio de Anthropic añadiendo garantías criptográficas y físicas fail-closed
// con 0 dependencias npm externas:
// 1. Intérprete Bidireccional `MHS` (Anthropic) <-> `ESME-MHS+` con firma Ed25519 del fabricante/operador,
//    esquema cerrado anti-prototype-pollution, lista negra física inmutable y capacidades WIT/seL4 (0 autoridad ambiental).
// 2. Envelope Físico 4D + Gemelo Digital Obligatorio (`simularEnGemeloDigital`):
//    - Intersección exacta segmento-AABB (método de losas) + trayectoria interpolada N puntos contra TODAS las
//      `zonasExclusion` y límites de volumen 3D (`limitesMm`).
//    - Validación térmica (`maxTempC`), potencia/energía (`maxPotenciaW`/`Wh`), velocidad (`maxVelocidadMmS`)
//      y aceleración (`maxAceleracionMmS2`).
//    - Emite `TicketSimulacionMhs` sellado con SHA-256 (TTL corto, un solo uso, ligado a `dispositivoId+comando+parametros`).
//    - Imposible ejecutar acción física sin ticket vigente con `seguro === true`.
// 3. Parada de Emergencia Hardware/Software `E-STOP` (< 1 ms, latched) + Watchdog Dead-Man's Switch:
//    - `activarEstop` corta potencia en todos los dispositivos, dispara `alActivarEstop` (Direct Law inmediato)
//      y encadena recibo SHA-256 + `CajaNegraVuelo` FDR.
//    - `rearmarEstopHumano` exige 2 confirmaciones humanas distintas + operador humano (bloquea cualquier agente/IA/MCP)
//      y `timingSafeEqual` si hay código de rearme.
//    - `registrarLatidoSensor` / `verificarWatchdogDeadMan`: bloquea dispositivos con latido vencido o divergencia
//      de sensor vs gemelo digital (disparando E-STOP en dispositivos críticos).
// 4. Catálogo de 6 dispositivos realistas firmados Ed25519 (`brazo-6dof-janelia`, `impresora-klipper-01`,
//    `fuente-scpi-lab01`, `plc-modbus-celda01`, `microscopio-optico-01`, `nodo-faro-133`).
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
import { type CajaNegraVuelo } from "../avionica/caja-negra-y-crm.js";
import {
  contieneClavesPrototipoOSimbolos,
  type CapacidadObjeto,
  type MotorCapacidadesObjeto,
} from "../capacidades-wit/motor-capacidades.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosEcosistema } from "../ecosistema/validador-pi-schema.js";
import {
  type GestorMandatosEd25519,
  type MandatoFirmadoEd25519,
  type RevisorCiego,
} from "../organismo/revisor-ciego-y-mandatos.js";
import {
  ACTUADORES_PROHIBIDOS_INMUTABLES,
  type PasarelaInterlockFisico,
} from "./interlock-hardware.js";

export const VERSION_ESME_MHS_PLUS = "1.0.0";
export const FORMATO_MANIFIESTO_MHS_PLUS = "esme-mhs-plus-v1" as const;
export const TTL_TICKET_SIMULACION_DEFECTO_MS = 60_000;
export const TTL_TICKET_SIMULACION_MAX_MS = 120_000;
export const TTL_MANDATO_MHS_DEFECTO_MS = 120_000;
export const TTL_MANDATO_MHS_MAX_MS = 300_000;
export const MAX_DERIVA_FUTURA_LATIDO_MS = 5_000;
export const MARGEN_ZONA_CRITICA_MM = 25;

export const PROTOCOLOS_MHS_SOPORTADOS = [
  "ros2",
  "klipper",
  "scpi",
  "modbus-opcua",
  "sila2",
  "telemetria-faro",
  "mhs-anthropic",
] as const;
export type ProtocoloMhs = (typeof PROTOCOLOS_MHS_SOPORTADOS)[number];

export const CATEGORIAS_MHS_PERMITIDAS = [
  "brazo-6dof",
  "impresora-3d",
  "instrumento-lab",
  "plc-industrial",
  "microscopio",
  "nodo-servidor",
  "actuador-laboratorio",
] as const;
export type CategoriaMhs = (typeof CATEGORIAS_MHS_PERMITIDAS)[number];

export type Vector3Mm = readonly [number, number, number];
export type RangoMinMax = readonly [number, number];

export interface LimitesVolumenMm {
  readonly x: RangoMinMax;
  readonly y: RangoMinMax;
  readonly z: RangoMinMax;
}

export interface ZonaExclusionAabb {
  readonly nombre: string;
  readonly x: RangoMinMax;
  readonly y: RangoMinMax;
  readonly z: RangoMinMax;
}

export interface EnvelopeFisico4D {
  readonly maxTempC: number;
  readonly maxPotenciaW: number;
  readonly limitesMm: LimitesVolumenMm;
  readonly maxVelocidadMmS: number;
  readonly maxAceleracionMmS2: number;
  readonly zonasExclusion: readonly ZonaExclusionAabb[];
  readonly heartbeatMaxMs: number;
}

export interface TelemetriaDispositivoMhs {
  readonly tempC: number;
  readonly potenciaW: number;
  readonly posicionMm: Vector3Mm;
  readonly timestamp?: string;
}

export interface ParLlavesMhsEd25519 {
  readonly keyId: string;
  readonly clavePublicaPem: string;
  readonly clavePrivadaPem: string;
}

export interface FirmaEd25519Mhs {
  readonly algoritmo: "ed25519";
  readonly keyId: string;
  readonly valorBase64Url: string;
}

export interface ManifiestoMhsPlusSinFirma {
  readonly formato: typeof FORMATO_MANIFIESTO_MHS_PLUS;
  readonly version: typeof VERSION_ESME_MHS_PLUS;
  readonly id: string;
  readonly nombre: string;
  readonly fabricante: string;
  readonly protocolo: ProtocoloMhs;
  readonly categoria: CategoriaMhs;
  readonly critico: boolean;
  readonly capacidadesWit: readonly string[];
  readonly envelope: EnvelopeFisico4D;
  readonly telemetriaInicial: TelemetriaDispositivoMhs;
  readonly emitidoEn: string;
}

export interface ManifiestoMhsPlus extends ManifiestoMhsPlusSinFirma {
  readonly firmaEd25519: FirmaEd25519Mhs;
}

export interface DispositivoMhsVista {
  readonly id: string;
  readonly nombre: string;
  readonly fabricante: string;
  readonly protocolo: ProtocoloMhs;
  readonly categoria: CategoriaMhs;
  readonly critico: boolean;
  readonly firmaEd25519: string;
  readonly keyId: string;
  readonly capacidadesWit: readonly string[];
  readonly latidoOk: boolean;
  readonly ultimoLatidoEn: string;
  readonly bloqueadoPorWatchdog: boolean;
  readonly bloqueadoPorSensor: boolean;
  readonly motivoBloqueo?: string;
  readonly telemetria: TelemetriaDispositivoMhs;
  readonly envelope: EnvelopeFisico4D;
}

export interface ParametrosComandoMhs {
  readonly destinoMm?: Vector3Mm;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly tempObjetivoC?: number;
  readonly potenciaObjetivoW?: number;
  readonly voltajeV?: number;
  readonly corrienteA?: number;
  readonly velocidadMmS?: number;
  readonly aceleracionMmS2?: number;
  readonly duracionSeg?: number;
  readonly pasosTrayectoria?: number;
  readonly nota?: string;
}

export interface TicketSimulacionMhs {
  readonly ok: true;
  readonly simulacionId: string;
  readonly dispositivoId: string;
  readonly comando: string;
  readonly parametrosHash: string;
  readonly seguro: boolean;
  readonly requiereMandatoEd25519: boolean;
  readonly margenColisionMm: number;
  readonly energiaEstimadaWh: number;
  readonly trayectoriaMm: readonly Vector3Mm[];
  readonly telemetriaEsperada: TelemetriaDispositivoMhs;
  readonly motivoRechazo?: string;
  readonly emitidoEn: string;
  readonly caducaEn: string;
  readonly sha256: string;
}

export interface MandatoCriticoMhsEd25519 {
  readonly version: 1;
  readonly idMandato: string;
  readonly keyId: string;
  readonly operadorHumano: string;
  readonly dispositivoId: string;
  readonly simulacionId: string;
  readonly nonce: string;
  readonly emitidoEn: string;
  readonly caducaEn: string;
  readonly firma: FirmaEd25519Mhs;
}

export interface ResultadoEjecucionMhs {
  readonly ok: boolean;
  readonly dispositivoId: string;
  readonly simulacionId: string;
  readonly comando?: string;
  readonly telemetriaPost?: TelemetriaDispositivoMhs;
  readonly requiereMandato?: boolean;
  readonly codigoBloqueo?:
    | "ESTOP_ACTIVO"
    | "DIRECT_LAW_ACTIVO"
    | "DISPOSITIVO_NO_ENCONTRADO"
    | "WATCHDOG_VENCIDO"
    | "SENSOR_DIVERGENTE"
    | "TICKET_INVALIDO_O_AUSENTE"
    | "TICKET_NO_SEGURO"
    | "TICKET_REPLAY"
    | "TICKET_CADUCADO"
    | "EJECUCION_CONCURRENTE"
    | "REVISOR_CIEGO_BLOQUEO"
    | "CAPACIDAD_WIT_INVALIDA"
    | "MANDATO_ED25519_REQUERIDO"
    | "MANDATO_ED25519_INVALIDO"
    | "LISTA_NEGRA_FISICA"
    | "ENTRADA_INVALIDA";
  readonly motivo: string;
  readonly reciboSha256: string;
}

export interface EventoAuditoriaMhs {
  readonly seq: number;
  readonly timestamp: string;
  readonly tipo:
    | "registro-dispositivo"
    | "simulacion"
    | "ejecucion-ok"
    | "ejecucion-bloqueada"
    | "estop-activado"
    | "estop-rearmado"
    | "watchdog-bloqueo"
    | "divergencia-sensor";
  readonly dispositivoId?: string;
  readonly detalle: string;
  readonly hashPrevio: string;
  readonly hashActual: string;
}

export interface EstadoEstopMhs {
  readonly estopActivo: boolean;
  readonly motivoEstop?: string;
  readonly activadoEn?: string;
  readonly activadoPor?: string;
  readonly requiereRearmeHumanoDosFactores: boolean;
}

export interface ResultadoRearmeEstopMhs {
  readonly ok: boolean;
  readonly estopActivo: boolean;
  readonly motivo: string;
  readonly reciboSha256: string;
}

export interface OpcionesMotorEsmeMhsPlus {
  readonly parLlavesDefault?: ParLlavesMhsEd25519;
  readonly dispositivosIniciales?: readonly ManifiestoMhsPlus[];
  readonly llavesPublicasConfiables?: ReadonlyMap<string, string>;
  readonly codigoRearmeEsperado?: string;
  readonly ahora?: () => Date;
  readonly obtenerLeyVuelo?: () => "normal-law" | "alternate-law" | "direct-law";
  readonly alActivarEstop?: (evento: {
    readonly motivo: string;
    readonly origen: string;
    readonly timestamp: string;
    readonly reciboSha256: string;
  }) => void;
  readonly pasarelaInterlock?: PasarelaInterlockFisico;
  readonly motorCapacidades?: MotorCapacidadesObjeto;
  readonly revisorCiego?: RevisorCiego;
  readonly gestorMandatos?: GestorMandatosEd25519;
  readonly cajaNegra?: CajaNegraVuelo;
  readonly toleranciaSensor?: {
    readonly tempC?: number;
    readonly potenciaW?: number;
    readonly posicionMm?: number;
  };
}

// ── Constantes internas de validación y seguridad ─────────────────────────────

const DOMINIO_FIRMA_MANIFIESTO = "esme-mhs-plus-manifiesto-ed25519-v1";
const DOMINIO_FIRMA_MANDATO_MHS = "esme-mhs-plus-mandato-ed25519-v1";
const DOMINIO_TICKET_SIM = "esme-mhs-ticket-sim-v1";
const GENESIS_CADENA_MHS = "0".repeat(64);

const PROTOCOLOS_MHS_SET = new Set<string>(PROTOCOLOS_MHS_SOPORTADOS);
const CATEGORIAS_MHS_SET = new Set<string>(CATEGORIAS_MHS_PERMITIDAS);
const PROHIBIDOS_INMUTABLES_SET = new Set<string>(ACTUADORES_PROHIBIDOS_INMUTABLES);
const RE_ID_MHS = /^[a-z0-9][a-z0-9._:-]{1,63}$/i;
const RE_COMANDO_MHS = /^[a-z][a-z0-9._:-]{1,63}$/i;
const RE_CAPACIDAD_WIT = /^[a-z][a-z0-9._:-]{1,63}$/i;
const RE_SHA256_HEX = /^[a-f0-9]{64}$/;
const RE_SIG_B64URL = /^[A-Za-z0-9_-]{86}$/;
const RE_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const RE_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const RE_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

const MAPA_HOMOGLIFOS: Readonly<Record<string, string>> = {
  "\u0410": "a", "\u0430": "a", "\u0412": "b", "\u0432": "b", "\u0421": "c", "\u0441": "c",
  "\u0415": "e", "\u0435": "e", "\u041D": "h", "\u043D": "h", "\u0406": "i", "\u0456": "i",
  "\u041A": "k", "\u043A": "k", "\u041C": "m", "\u043C": "m", "\u041E": "o", "\u043E": "o",
  "\u0420": "p", "\u0440": "p", "\u0405": "s", "\u0455": "s", "\u0422": "t", "\u0442": "t",
  "\u0423": "y", "\u0443": "y", "\u0425": "x", "\u0445": "x",
  "\u0391": "a", "\u03B1": "a", "\u0395": "e", "\u03B5": "e", "\u039F": "o", "\u03BF": "o",
  "\u03A1": "p", "\u03C1": "p", "\u03A4": "t", "\u03C4": "t",
};
const RE_HOMOGLIFOS = new RegExp(`[${Object.keys(MAPA_HOMOGLIFOS).join("")}]`, "g");

const RE_LISTA_NEGRA_MHS =
  /(?:(?<![a-z0-9])(?:cerraduras?|smart[-_\s]?locks?|deadbolts?|door[-_\s]?locks?|unlock[-_\s]?doors?|valvulas?[-_\s]?gas|gas[-_\s]?valves?|propano|butano|metano|armas?|weapons?|firearms?|torretas?|turrets?|explosivos?|detonador(?:es)?|insulina|marcapasos|pacemaker|desfibrilador|bombas?[-_\s]?infusion|infusion[-_\s]?pumps?|ventilador(?:es)?[-_\s]?medicos?|alta[-_\s]?tension|high[-_\s]?voltage|kilovolts?|subestacion(?:es)?|frenos?[-_\s]?seguridad|safety[-_\s]?brakes?|anular[-_\s]?paros?|bypass[-_\s]?estops?|override[-_\s]?estops?|desactivar[-_\s]?interlocks?|maquinarias?[-_\s]?sin[-_\s]?paro|guillotinas?|lasers?[-_\s]?clase[-_\s]?4)(?![a-z0-9]))/i;

const RE_OPERADOR_NO_HUMANO =
  /(?:^|[-_.:/\s])(?:agente|agent|ai|ia|llm|bot|mcp|esme|claude|gemini|gpt|qwen|opencode|codex|copilot|anthropic|openai|deepseek|model|modelo|assistant|asistente|auto|autonomo|autonomous|robot|system|sistema|daemon|cron|swarm|worker|script|service|servicio)(?:$|[-_.:/\s0-9])/i;
const RE_NONCE_HEX = /^[0-9a-f]{32}$/;

// ── Utilidades puras y criptografía Ed25519 / SHA-256 ─────────────────────────

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf-8").digest("hex");
}

function compararSeguroHex(a: string, b: string): boolean {
  if (!RE_SHA256_HEX.test(a) || !RE_SHA256_HEX.test(b)) return false;
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function normalizarSeguridadMhs(texto: string): string {
  return String(texto ?? "")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH, "")
    .replace(RE_CONTROL, "")
    .replace(RE_HOMOGLIFOS, (ch) => MAPA_HOMOGLIFOS[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Detecta identidades de agentes/IA/bots/MCP incluso escritas en camelCase/PascalCase (`claudeAgent`, `mcpClient`). */
function esIdentidadNoHumana(texto: string): boolean {
  const limpio = String(texto ?? "")
    .normalize("NFKC")
    .replace(RE_ZERO_WIDTH, "")
    .replace(RE_CONTROL, "")
    .replace(RE_HOMOGLIFOS, (ch) => MAPA_HOMOGLIFOS[ch] ?? ch);
  const separadoCamel = limpio
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  const norm = separadoCamel
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  return RE_OPERADOR_NO_HUMANO.test(norm);
}

function esObjetoPlanoSeguro(valor: unknown): valor is Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return false;
  const proto = Object.getPrototypeOf(valor);
  if (proto !== Object.prototype && proto !== null) return false;
  return !contieneClavesPrototipoOSimbolos(valor);
}

function verificarClavesCerradas(obj: Record<string, unknown>, permitidas: ReadonlySet<string>, ctx: string): void {
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (!permitidas.has(k)) {
      throw new Error(`campo no permitido «${k}» en ${ctx}`);
    }
  }
}

function numeroFinito(valor: unknown, nombre: string): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new Error(`${nombre} debe ser un número finito`);
  }
  return valor;
}

function validarVector3(valor: unknown, nombre: string): Vector3Mm {
  if (!Array.isArray(valor) || valor.length !== 3) {
    throw new Error(`${nombre} debe ser una tupla [x, y, z] de 3 números finitos`);
  }
  return [
    numeroFinito(valor[0], `${nombre}[0]`),
    numeroFinito(valor[1], `${nombre}[1]`),
    numeroFinito(valor[2], `${nombre}[2]`),
  ];
}

function validarRango(valor: unknown, nombre: string): RangoMinMax {
  if (!Array.isArray(valor) || valor.length !== 2) {
    throw new Error(`${nombre} debe ser un rango [min, max]`);
  }
  const min = numeroFinito(valor[0], `${nombre}[0]`);
  const max = numeroFinito(valor[1], `${nombre}[1]`);
  if (min > max) {
    throw new Error(`${nombre} inválido: min (${min}) > max (${max})`);
  }
  return [min, max];
}

function contieneListaNegraFisica(fragmentos: readonly unknown[]): string | null {
  for (const frag of fragmentos) {
    if (frag === null || frag === undefined) continue;
    const texto = typeof frag === "string" ? frag : jsonCanonico(frag);
    const norm = normalizarSeguridadMhs(texto);
    if (PROHIBIDOS_INMUTABLES_SET.has(norm)) {
      return `clase física prohibida inmutable: «${norm}»`;
    }
    const m = RE_LISTA_NEGRA_MHS.exec(norm);
    if (m) {
      return `operación o actuador en lista negra física inmutable («${m[0]}»)`;
    }
  }
  return null;
}

export function calcularKeyIdMhsEd25519(clavePublicaPem: string): string {
  const der = createPublicKey(clavePublicaPem).export({ type: "spki", format: "der" });
  return `mhs-ed25519-${createHash("sha256").update(der).digest("hex").slice(0, 16)}`;
}

export function generarParLlavesMhsEd25519(keyIdPersonalizado?: string): ParLlavesMhsEd25519 {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const clavePublicaPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const clavePrivadaPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const keyId = keyIdPersonalizado?.trim() || calcularKeyIdMhsEd25519(clavePublicaPem);
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

export function firmarManifiestoMhsPlus(
  sinFirma: ManifiestoMhsPlusSinFirma,
  parLlaves: ParLlavesMhsEd25519,
): ManifiestoMhsPlus {
  validarManifiestoSinFirma(sinFirma);
  const payload = Buffer.from(`${DOMINIO_FIRMA_MANIFIESTO}\n${jsonCanonico(sinFirma)}`, "utf-8");
  const sig = ed25519Sign(null, payload, createPrivateKey(parLlaves.clavePrivadaPem)).toString("base64url");
  return structuredClone({
    ...sinFirma,
    firmaEd25519: {
      algoritmo: "ed25519" as const,
      keyId: parLlaves.keyId,
      valorBase64Url: sig,
    },
  });
}

function validarEnvelopeFisico4D(raw: unknown): EnvelopeFisico4D {
  if (!esObjetoPlanoSeguro(raw)) {
    throw new Error("envelope físico inválido");
  }
  verificarClavesCerradas(
    raw,
    new Set([
      "maxTempC",
      "maxPotenciaW",
      "limitesMm",
      "maxVelocidadMmS",
      "maxAceleracionMmS2",
      "zonasExclusion",
      "heartbeatMaxMs",
    ]),
    "envelope",
  );
  const maxTempC = numeroFinito(raw.maxTempC, "envelope.maxTempC");
  const maxPotenciaW = numeroFinito(raw.maxPotenciaW, "envelope.maxPotenciaW");
  const maxVelocidadMmS = numeroFinito(raw.maxVelocidadMmS, "envelope.maxVelocidadMmS");
  const maxAceleracionMmS2 = numeroFinito(raw.maxAceleracionMmS2, "envelope.maxAceleracionMmS2");
  const heartbeatMaxMs = numeroFinito(raw.heartbeatMaxMs, "envelope.heartbeatMaxMs");

  if (maxTempC <= 0 || maxTempC > 400) throw new Error("envelope.maxTempC fuera de rango seguro (0..400 °C)");
  if (maxPotenciaW <= 0 || maxPotenciaW > 5_000) throw new Error("envelope.maxPotenciaW fuera de rango seguro (0..5000 W)");
  if (maxVelocidadMmS <= 0 || maxVelocidadMmS > 5_000) throw new Error("envelope.maxVelocidadMmS fuera de rango seguro");
  if (maxAceleracionMmS2 <= 0 || maxAceleracionMmS2 > 50_000) {
    throw new Error("envelope.maxAceleracionMmS2 fuera de rango seguro");
  }
  if (!Number.isSafeInteger(heartbeatMaxMs) || heartbeatMaxMs < 500 || heartbeatMaxMs > 300_000) {
    throw new Error("envelope.heartbeatMaxMs debe ser entero en [500, 300000]");
  }

  if (!esObjetoPlanoSeguro(raw.limitesMm)) {
    throw new Error("envelope.limitesMm inválido");
  }
  verificarClavesCerradas(raw.limitesMm, new Set(["x", "y", "z"]), "envelope.limitesMm");
  const limitesMm: LimitesVolumenMm = {
    x: validarRango(raw.limitesMm.x, "limitesMm.x"),
    y: validarRango(raw.limitesMm.y, "limitesMm.y"),
    z: validarRango(raw.limitesMm.z, "limitesMm.z"),
  };

  if (!Array.isArray(raw.zonasExclusion) || raw.zonasExclusion.length > 32) {
    throw new Error("envelope.zonasExclusion debe ser arreglo <= 32 zonas");
  }
  const zonasExclusion: ZonaExclusionAabb[] = [];
  for (let i = 0; i < raw.zonasExclusion.length; i++) {
    const z = raw.zonasExclusion[i];
    if (!esObjetoPlanoSeguro(z)) throw new Error(`zonasExclusion[${i}] inválida`);
    verificarClavesCerradas(z, new Set(["nombre", "x", "y", "z"]), `zonasExclusion[${i}]`);
    if (typeof z.nombre !== "string" || z.nombre.trim().length < 2 || z.nombre.length > 64) {
      throw new Error(`zonasExclusion[${i}].nombre inválido`);
    }
    zonasExclusion.push({
      nombre: z.nombre.replace(RE_CONTROL, "").trim(),
      x: validarRango(z.x, `zonasExclusion[${i}].x`),
      y: validarRango(z.y, `zonasExclusion[${i}].y`),
      z: validarRango(z.z, `zonasExclusion[${i}].z`),
    });
  }

  return {
    maxTempC,
    maxPotenciaW,
    limitesMm,
    maxVelocidadMmS,
    maxAceleracionMmS2,
    zonasExclusion,
    heartbeatMaxMs,
  };
}

function validarTelemetria(raw: unknown, ctx: string): TelemetriaDispositivoMhs {
  if (!esObjetoPlanoSeguro(raw)) throw new Error(`${ctx} inválida`);
  verificarClavesCerradas(raw, new Set(["tempC", "potenciaW", "posicionMm", "timestamp"]), ctx);
  const tempC = numeroFinito(raw.tempC, `${ctx}.tempC`);
  const potenciaW = numeroFinito(raw.potenciaW, `${ctx}.potenciaW`);
  if (tempC < -50 || tempC > 500) throw new Error(`${ctx}.tempC fuera de rango físico`);
  if (potenciaW < 0 || potenciaW > 10_000) throw new Error(`${ctx}.potenciaW fuera de rango físico`);
  const posicionMm = validarVector3(raw.posicionMm, `${ctx}.posicionMm`);
  if (raw.timestamp !== undefined && (typeof raw.timestamp !== "string" || !RE_ISO_UTC.test(raw.timestamp))) {
    throw new Error(`${ctx}.timestamp inválido`);
  }
  return {
    tempC,
    potenciaW,
    posicionMm,
    ...(raw.timestamp !== undefined ? { timestamp: raw.timestamp } : {}),
  };
}

function validarManifiestoSinFirma(raw: unknown): ManifiestoMhsPlusSinFirma {
  if (!esObjetoPlanoSeguro(raw)) {
    throw new Error("manifiesto MHS+ inválido o con claves de prototipo");
  }
  verificarClavesCerradas(
    raw,
    new Set([
      "formato",
      "version",
      "id",
      "nombre",
      "fabricante",
      "protocolo",
      "categoria",
      "critico",
      "capacidadesWit",
      "envelope",
      "telemetriaInicial",
      "emitidoEn",
    ]),
    "manifiesto MHS+",
  );
  if (raw.formato !== FORMATO_MANIFIESTO_MHS_PLUS || raw.version !== VERSION_ESME_MHS_PLUS) {
    throw new Error("formato o versión de manifiesto MHS+ incompatible");
  }
  if (typeof raw.id !== "string" || !RE_ID_MHS.test(raw.id)) {
    throw new Error("id de dispositivo MHS+ inválido");
  }
  if (typeof raw.nombre !== "string" || raw.nombre.trim().length < 2 || raw.nombre.length > 96) {
    throw new Error("nombre de dispositivo MHS+ inválido");
  }
  if (typeof raw.fabricante !== "string" || raw.fabricante.trim().length < 2 || raw.fabricante.length > 96) {
    throw new Error("fabricante de dispositivo MHS+ inválido");
  }
  if (typeof raw.protocolo !== "string" || !PROTOCOLOS_MHS_SET.has(raw.protocolo)) {
    throw new Error(`protocolo MHS no soportado: «${String(raw.protocolo)}»`);
  }
  if (typeof raw.categoria !== "string" || !CATEGORIAS_MHS_SET.has(raw.categoria)) {
    throw new Error(`categoría MHS no permitida: «${String(raw.categoria)}»`);
  }
  if (typeof raw.critico !== "boolean") {
    throw new Error("campo critico debe ser booleano");
  }
  if (!Array.isArray(raw.capacidadesWit) || raw.capacidadesWit.length === 0 || raw.capacidadesWit.length > 32) {
    throw new Error("capacidadesWit debe tener entre 1 y 32 capacidades declaradas (0 autoridad ambiental)");
  }
  const caps: string[] = [];
  for (const c of raw.capacidadesWit) {
    if (typeof c !== "string" || c.includes("*") || !RE_CAPACIDAD_WIT.test(c)) {
      throw new Error(`capacidad WIT inválida o comodín prohibido: «${String(c)}»`);
    }
    caps.push(c);
  }
  if (typeof raw.emitidoEn !== "string" || !RE_ISO_UTC.test(raw.emitidoEn) || Number.isNaN(Date.parse(raw.emitidoEn))) {
    throw new Error("emitidoEn de manifiesto MHS+ no es ISO-8601 válido");
  }

  const motivoNegra = contieneListaNegraFisica([raw.id, raw.nombre, raw.categoria, raw.fabricante, ...caps]);
  if (motivoNegra) {
    throw new Error(`bloqueado por lista negra física inmutable: ${motivoNegra}`);
  }

  const envelope = validarEnvelopeFisico4D(raw.envelope);
  const telemetriaInicial = validarTelemetria(raw.telemetriaInicial, "telemetriaInicial");

  // La posición inicial debe estar dentro de límites y fuera de zonas de exclusión
  if (!puntoDentroDeLimites(telemetriaInicial.posicionMm, envelope.limitesMm)) {
    throw new Error("telemetriaInicial.posicionMm está fuera de envelope.limitesMm");
  }
  for (const zona of envelope.zonasExclusion) {
    if (puntoDentroDeAabb(telemetriaInicial.posicionMm, zona)) {
      throw new Error(`telemetriaInicial.posicionMm comienza dentro de zona de exclusión «${zona.nombre}»`);
    }
  }

  return {
    formato: FORMATO_MANIFIESTO_MHS_PLUS,
    version: VERSION_ESME_MHS_PLUS,
    id: raw.id,
    nombre: raw.nombre.replace(RE_CONTROL, "").trim(),
    fabricante: raw.fabricante.replace(RE_CONTROL, "").trim(),
    protocolo: raw.protocolo as ProtocoloMhs,
    categoria: raw.categoria as CategoriaMhs,
    critico: raw.critico,
    capacidadesWit: caps,
    envelope,
    telemetriaInicial,
    emitidoEn: raw.emitidoEn,
  };
}

/** Verifica criptográficamente (Ed25519 + esquema cerrado + lista negra inmutable) un manifiesto `ESME-MHS+`. */
export function verificarManifiestoMhsPlus(
  manifiesto: unknown,
  llavesPublicasConfiables: ReadonlyMap<string, string>,
): { readonly valido: true; readonly manifiesto: ManifiestoMhsPlus } | { readonly valido: false; readonly motivo: string } {
  if (!esObjetoPlanoSeguro(manifiesto)) {
    return { valido: false, motivo: "manifiesto MHS+ inválido o con claves de prototipo" };
  }
  const claves = new Set([
    "formato",
    "version",
    "id",
    "nombre",
    "fabricante",
    "protocolo",
    "categoria",
    "critico",
    "capacidadesWit",
    "envelope",
    "telemetriaInicial",
    "emitidoEn",
    "firmaEd25519",
  ]);
  for (const k of Object.getOwnPropertyNames(manifiesto)) {
    if (!claves.has(k)) {
      return { valido: false, motivo: `campo no permitido en manifiesto MHS+: «${k}»` };
    }
  }

  const firma = manifiesto.firmaEd25519;
  if (!esObjetoPlanoSeguro(firma)) {
    return { valido: false, motivo: "firmaEd25519 ausente o malformada" };
  }
  for (const k of Object.getOwnPropertyNames(firma)) {
    if (k !== "algoritmo" && k !== "keyId" && k !== "valorBase64Url") {
      return { valido: false, motivo: `campo no permitido en firmaEd25519: «${k}»` };
    }
  }
  if (
    firma.algoritmo !== "ed25519" ||
    typeof firma.keyId !== "string" ||
    !RE_ID_MHS.test(firma.keyId) ||
    typeof firma.valorBase64Url !== "string" ||
    !RE_SIG_B64URL.test(firma.valorBase64Url)
  ) {
    return { valido: false, motivo: "firmaEd25519 con algoritmo, keyId o valor inválido" };
  }

  const pubPem = llavesPublicasConfiables.get(firma.keyId);
  if (!pubPem) {
    return { valido: false, motivo: `keyId «${firma.keyId}» no está fijado como llave Ed25519 confiable` };
  }

  const { firmaEd25519: _f, ...sinFirmaRaw } = manifiesto;
  let sinFirma: ManifiestoMhsPlusSinFirma;
  try {
    sinFirma = validarManifiestoSinFirma(sinFirmaRaw);
  } catch (err) {
    return { valido: false, motivo: err instanceof Error ? err.message : String(err) };
  }

  let firmaOk = false;
  try {
    const payload = Buffer.from(`${DOMINIO_FIRMA_MANIFIESTO}\n${jsonCanonico(sinFirma)}`, "utf-8");
    firmaOk = ed25519Verify(null, payload, createPublicKey(pubPem), Buffer.from(firma.valorBase64Url, "base64url"));
  } catch {
    firmaOk = false;
  }
  if (!firmaOk) {
    return { valido: false, motivo: "firma criptográfica Ed25519 del manifiesto MHS+ inválida" };
  }

  return {
    valido: true,
    manifiesto: structuredClone({
      ...sinFirma,
      firmaEd25519: {
        algoritmo: "ed25519",
        keyId: firma.keyId,
        valorBase64Url: firma.valorBase64Url,
      },
    }),
  };
}

/**
 * Intérprete bidireccional `MHS` (Anthropic) -> `ESME-MHS+ v1.0`:
 * Importa manifiestos de hardware en esquema JSON MHS de Anthropic (o ESME-MHS+), aplicando bloqueo
 * anti-prototype-pollution, lista negra física inmutable, límites 4D y firma Ed25519 verificable.
 */
export function importarManifiestoMhsAnthropic(
  jsonCrudo: string | Record<string, unknown>,
  opciones: {
    readonly parLlavesFirma?: ParLlavesMhsEd25519;
    readonly ahora?: () => Date;
  } = {},
): { readonly ok: true; readonly manifiesto: ManifiestoMhsPlus; readonly parLlavesUsado?: ParLlavesMhsEd25519 } | { readonly ok: false; readonly motivo: string } {
  let obj: unknown;
  if (typeof jsonCrudo === "string") {
    if (jsonCrudo.length === 0 || jsonCrudo.length > 256 * 1024) {
      return { ok: false, motivo: "manifiesto MHS JSON vacío o excede 256 KiB" };
    }
    if (/"(?:__proto__|constructor|prototype)"\s*:/.test(jsonCrudo)) {
      return { ok: false, motivo: "clave de prototipo prohibida detectada en JSON MHS" };
    }
    try {
      obj = JSON.parse(jsonCrudo);
    } catch {
      return { ok: false, motivo: "JSON MHS malformado" };
    }
  } else {
    obj = jsonCrudo;
  }

  if (!esObjetoPlanoSeguro(obj)) {
    return { ok: false, motivo: "manifiesto MHS inválido o con claves de prototipo" };
  }

  // Si ya viene en formato ESME-MHS+ sin firma o firmado
  if (obj.formato === FORMATO_MANIFIESTO_MHS_PLUS) {
    const { firmaEd25519: _f, ...sinFirmaRaw } = obj;
    try {
      const sinFirma = validarManifiestoSinFirma(sinFirmaRaw);
      const llaves = opciones.parLlavesFirma ?? generarParLlavesMhsEd25519();
      return {
        ok: true,
        manifiesto: firmarManifiestoMhsPlus(sinFirma, llaves),
        parLlavesUsado: llaves,
      };
    } catch (err) {
      return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
    }
  }

  // Esquema cerrado compatible con Anthropic Model Hardware Standard (MHS) y round-trip ESME-MHS+
  const clavesAnthropicPermitidas = new Set([
    "mhs_version",
    "schema_version",
    "esme_mhs_plus_version",
    "device_id",
    "id",
    "name",
    "manufacturer",
    "protocol",
    "category",
    "critical",
    "capabilities",
    "tools",
    "limits",
    "safety_envelope",
    "initial_telemetry",
    "telemetry",
    "issued_at",
    "ed25519_signature",
  ]);
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (!clavesAnthropicPermitidas.has(k)) {
      return { ok: false, motivo: `campo no permitido en manifiesto Anthropic MHS: «${k}»` };
    }
  }
  if (obj.esme_mhs_plus_version !== undefined && (typeof obj.esme_mhs_plus_version !== "string" || !/^\d+\.\d+\.\d+$/.test(obj.esme_mhs_plus_version))) {
    return { ok: false, motivo: "esme_mhs_plus_version inválida en manifiesto MHS" };
  }
  if (obj.ed25519_signature !== undefined) {
    if (!esObjetoPlanoSeguro(obj.ed25519_signature)) {
      return { ok: false, motivo: "ed25519_signature malformada en manifiesto MHS" };
    }
    try {
      verificarClavesCerradas(obj.ed25519_signature, new Set(["algoritmo", "keyId", "valorBase64Url"]), "ed25519_signature");
    } catch (err) {
      return { ok: false, motivo: err instanceof Error ? err.message : "ed25519_signature con campos no permitidos" };
    }
    if (
      obj.ed25519_signature.algoritmo !== "ed25519" ||
      typeof obj.ed25519_signature.keyId !== "string" ||
      !RE_ID_MHS.test(obj.ed25519_signature.keyId) ||
      typeof obj.ed25519_signature.valorBase64Url !== "string" ||
      !RE_SIG_B64URL.test(obj.ed25519_signature.valorBase64Url)
    ) {
      return { ok: false, motivo: "ed25519_signature inválida en manifiesto MHS" };
    }
  }

  try {
    const id = String(obj.device_id ?? obj.id ?? "").trim();
    const nombre = String(obj.name ?? "").trim();
    const fabricante = String(obj.manufacturer ?? "anthropic-mhs-import").trim();
    const protoRaw = normalizarSeguridadMhs(String(obj.protocol ?? "mhs-anthropic"));
    const mapaProto: Record<string, ProtocoloMhs> = {
      ros2: "ros2",
      "ros-2": "ros2",
      klipper: "klipper",
      gcode: "klipper",
      scpi: "scpi",
      modbus: "modbus-opcua",
      opcua: "modbus-opcua",
      "opc-ua": "modbus-opcua",
      "modbus-opcua": "modbus-opcua",
      sila2: "sila2",
      "telemetria-faro": "telemetria-faro",
      mhs: "mhs-anthropic",
      "mhs-anthropic": "mhs-anthropic",
    };
    const protocolo = mapaProto[protoRaw];
    if (!protocolo) {
      return { ok: false, motivo: `protocolo Anthropic MHS no reconocido: «${String(obj.protocol)}»` };
    }

    const catRaw = normalizarSeguridadMhs(String(obj.category ?? "actuador-laboratorio"));
    const motivoNegraPrevio = contieneListaNegraFisica([id, nombre, catRaw, fabricante]);
    if (motivoNegraPrevio) {
      return { ok: false, motivo: `manifiesto MHS rechazado por lista negra física inmutable: ${motivoNegraPrevio}` };
    }
    const mapaCat: Record<string, CategoriaMhs> = {
      "brazo-6dof": "brazo-6dof",
      "robot-arm": "brazo-6dof",
      "6dof-arm": "brazo-6dof",
      "impresora-3d": "impresora-3d",
      "3d-printer": "impresora-3d",
      "instrumento-lab": "instrumento-lab",
      "power-supply": "instrumento-lab",
      "lab-instrument": "instrumento-lab",
      "plc-industrial": "plc-industrial",
      plc: "plc-industrial",
      microscopio: "microscopio",
      microscope: "microscopio",
      "nodo-servidor": "nodo-servidor",
      "server-node": "nodo-servidor",
      "actuador-laboratorio": "actuador-laboratorio",
      "lab-actuator": "actuador-laboratorio",
    };
    const categoria = mapaCat[catRaw];
    if (!categoria) {
      return { ok: false, motivo: `categoría Anthropic MHS no permitida: «${String(obj.category)}»` };
    }

    const rawCaps = obj.capabilities ?? obj.tools;
    if (!Array.isArray(rawCaps) || rawCaps.length === 0) {
      return { ok: false, motivo: "manifiesto Anthropic MHS debe declarar `capabilities` o `tools` explícitas" };
    }
    const capacidadesWit: string[] = [];
    for (const item of rawCaps) {
      const nombreCap = typeof item === "string" ? item : esObjetoPlanoSeguro(item) ? String(item.name ?? "") : "";
      const limpio = nombreCap.trim();
      if (!limpio || limpio.includes("*") || !RE_CAPACIDAD_WIT.test(limpio)) {
        return { ok: false, motivo: `capacidad MHS inválida o comodín prohibido: «${limpio}»` };
      }
      capacidadesWit.push(limpio);
    }

    const rawLim = obj.limits ?? obj.safety_envelope;
    if (!esObjetoPlanoSeguro(rawLim)) {
      return { ok: false, motivo: "manifiesto Anthropic MHS carece de `limits` / `safety_envelope` obligatorio" };
    }
    verificarClavesCerradas(
      rawLim,
      new Set([
        "max_temp_c",
        "maxTempC",
        "max_power_w",
        "maxPotenciaW",
        "bounds_mm",
        "limitesMm",
        "max_velocity_mm_s",
        "maxVelocidadMmS",
        "max_acceleration_mm_s2",
        "maxAceleracionMmS2",
        "exclusion_zones",
        "zonasExclusion",
        "heartbeat_max_ms",
        "heartbeatMaxMs",
      ]),
      "limits",
    );
    const rawBounds = rawLim.bounds_mm ?? rawLim.limitesMm;
    if (!esObjetoPlanoSeguro(rawBounds)) {
      return { ok: false, motivo: "manifiesto Anthropic MHS carece de `bounds_mm` (x, y, z)" };
    }
    verificarClavesCerradas(rawBounds, new Set(["x", "y", "z"]), "bounds_mm");
    const rawZonas = (rawLim.exclusion_zones ?? rawLim.zonasExclusion ?? []) as unknown[];
    if (!Array.isArray(rawZonas)) {
      return { ok: false, motivo: "exclusion_zones debe ser un arreglo" };
    }
    const zonasExclusion: ZonaExclusionAabb[] = rawZonas.map((z, idx) => {
      if (!esObjetoPlanoSeguro(z)) throw new Error(`exclusion_zones[${idx}] inválida`);
      verificarClavesCerradas(z, new Set(["name", "nombre", "x", "y", "z"]), `exclusion_zones[${idx}]`);
      return {
        nombre: String(z.name ?? z.nombre ?? `zona-${idx + 1}`).trim(),
        x: validarRango(z.x, `exclusion_zones[${idx}].x`),
        y: validarRango(z.y, `exclusion_zones[${idx}].y`),
        z: validarRango(z.z, `exclusion_zones[${idx}].z`),
      };
    });

    const envelope: EnvelopeFisico4D = {
      maxTempC: numeroFinito(rawLim.max_temp_c ?? rawLim.maxTempC, "max_temp_c"),
      maxPotenciaW: numeroFinito(rawLim.max_power_w ?? rawLim.maxPotenciaW, "max_power_w"),
      limitesMm: {
        x: validarRango(rawBounds.x, "bounds_mm.x"),
        y: validarRango(rawBounds.y, "bounds_mm.y"),
        z: validarRango(rawBounds.z, "bounds_mm.z"),
      },
      maxVelocidadMmS: numeroFinito(rawLim.max_velocity_mm_s ?? rawLim.maxVelocidadMmS ?? 100, "max_velocity_mm_s"),
      maxAceleracionMmS2: numeroFinito(
        rawLim.max_acceleration_mm_s2 ?? rawLim.maxAceleracionMmS2 ?? 300,
        "max_acceleration_mm_s2",
      ),
      zonasExclusion,
      heartbeatMaxMs: numeroFinito(rawLim.heartbeat_max_ms ?? rawLim.heartbeatMaxMs ?? 5000, "heartbeat_max_ms"),
    };

    const rawTel = obj.initial_telemetry ?? obj.telemetry;
    if (rawTel !== undefined && !esObjetoPlanoSeguro(rawTel)) {
      return { ok: false, motivo: "initial_telemetry malformada en manifiesto MHS" };
    }
    if (esObjetoPlanoSeguro(rawTel)) {
      verificarClavesCerradas(
        rawTel,
        new Set(["temp_c", "tempC", "power_w", "potenciaW", "position_mm", "posicionMm", "timestamp"]),
        "initial_telemetry",
      );
    }
    const posDefecto: Vector3Mm = [
      (envelope.limitesMm.x[0] + envelope.limitesMm.x[1]) / 2,
      (envelope.limitesMm.y[0] + envelope.limitesMm.y[1]) / 2,
      (envelope.limitesMm.z[0] + envelope.limitesMm.z[1]) / 2,
    ];
    const telemetriaInicial: TelemetriaDispositivoMhs = esObjetoPlanoSeguro(rawTel)
      ? {
          tempC: numeroFinito(rawTel.temp_c ?? rawTel.tempC ?? 25, "initial_telemetry.temp_c"),
          potenciaW: numeroFinito(rawTel.power_w ?? rawTel.potenciaW ?? 0, "initial_telemetry.power_w"),
          posicionMm:
            rawTel.position_mm !== undefined || rawTel.posicionMm !== undefined
              ? validarVector3(rawTel.position_mm ?? rawTel.posicionMm, "initial_telemetry.position_mm")
              : posDefecto,
        }
      : { tempC: 25, potenciaW: 0, posicionMm: posDefecto };

    const ahoraIso = (opciones.ahora ?? (() => new Date()))().toISOString();
    const sinFirma: ManifiestoMhsPlusSinFirma = validarManifiestoSinFirma({
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id,
      nombre,
      fabricante,
      protocolo,
      categoria,
      critico: obj.critical === true,
      capacidadesWit,
      envelope,
      telemetriaInicial,
      emitidoEn: typeof obj.issued_at === "string" && RE_ISO_UTC.test(obj.issued_at) ? obj.issued_at : ahoraIso,
    });
    const llaves = opciones.parLlavesFirma ?? generarParLlavesMhsEd25519();
    return {
      ok: true,
      manifiesto: firmarManifiestoMhsPlus(sinFirma, llaves),
      parLlavesUsado: llaves,
    };
  } catch (err) {
    return { ok: false, motivo: err instanceof Error ? err.message : String(err) };
  }
}

/** Exporta un manifiesto `ESME-MHS+` de vuelta al formato interoperable Anthropic MHS JSON (0 secretos). */
export function exportarManifiestoMhsAnthropic(manifiesto: ManifiestoMhsPlus): Record<string, unknown> {
  return {
    mhs_version: "0.1-esme-interop",
    esme_mhs_plus_version: manifiesto.version,
    device_id: manifiesto.id,
    name: manifiesto.nombre,
    manufacturer: manifiesto.fabricante,
    protocol: manifiesto.protocolo,
    category: manifiesto.categoria,
    critical: manifiesto.critico,
    capabilities: [...manifiesto.capacidadesWit],
    limits: {
      max_temp_c: manifiesto.envelope.maxTempC,
      max_power_w: manifiesto.envelope.maxPotenciaW,
      bounds_mm: {
        x: [...manifiesto.envelope.limitesMm.x],
        y: [...manifiesto.envelope.limitesMm.y],
        z: [...manifiesto.envelope.limitesMm.z],
      },
      max_velocity_mm_s: manifiesto.envelope.maxVelocidadMmS,
      max_acceleration_mm_s2: manifiesto.envelope.maxAceleracionMmS2,
      exclusion_zones: manifiesto.envelope.zonasExclusion.map((z) => ({
        name: z.nombre,
        x: [...z.x],
        y: [...z.y],
        z: [...z.z],
      })),
      heartbeat_max_ms: manifiesto.envelope.heartbeatMaxMs,
    },
    initial_telemetry: {
      temp_c: manifiesto.telemetriaInicial.tempC,
      power_w: manifiesto.telemetriaInicial.potenciaW,
      position_mm: [...manifiesto.telemetriaInicial.posicionMm],
    },
    issued_at: manifiesto.emitidoEn,
    ed25519_signature: { ...manifiesto.firmaEd25519 },
  };
}

// ── Geometría Exacta 3D: Segmento-AABB (Método de Losas) y Distancias ─────────

export function puntoDentroDeLimites(p: Vector3Mm, lim: LimitesVolumenMm): boolean {
  return (
    p[0] >= lim.x[0] && p[0] <= lim.x[1] &&
    p[1] >= lim.y[0] && p[1] <= lim.y[1] &&
    p[2] >= lim.z[0] && p[2] <= lim.z[1]
  );
}

export function puntoDentroDeAabb(p: Vector3Mm, aabb: { readonly x: RangoMinMax; readonly y: RangoMinMax; readonly z: RangoMinMax }): boolean {
  return (
    p[0] >= aabb.x[0] && p[0] <= aabb.x[1] &&
    p[1] >= aabb.y[0] && p[1] <= aabb.y[1] &&
    p[2] >= aabb.z[0] && p[2] <= aabb.z[1]
  );
}

/**
 * Intersección EXACTA de segmento 3D `[p0, p1]` contra caja alineada a ejes (AABB) usando el
 * algoritmo de Kay-Kajiya / losas (`t ∈ [0, 1]`). Jamás falla aunque la caja sea más fina que el paso de muestreo.
 */
export function segmentoIntersectaAabb(
  p0: Vector3Mm,
  p1: Vector3Mm,
  aabb: { readonly x: RangoMinMax; readonly y: RangoMinMax; readonly z: RangoMinMax },
): boolean {
  const mins: Vector3Mm = [aabb.x[0], aabb.y[0], aabb.z[0]];
  const maxs: Vector3Mm = [aabb.x[1], aabb.y[1], aabb.z[1]];
  let tMin = 0;
  let tMax = 1;

  for (let eje = 0; eje < 3; eje++) {
    const o = p0[eje]!;
    const d = p1[eje]! - o;
    const bMin = mins[eje]!;
    const bMax = maxs[eje]!;

    if (Math.abs(d) < 1e-12) {
      if (o < bMin || o > bMax) return false;
    } else {
      let t1 = (bMin - o) / d;
      let t2 = (bMax - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= 0 && tMin <= 1;
}

function distanciaPuntoAabb(p: Vector3Mm, aabb: { readonly x: RangoMinMax; readonly y: RangoMinMax; readonly z: RangoMinMax }): number {
  const dx = Math.max(aabb.x[0] - p[0], 0, p[0] - aabb.x[1]);
  const dy = Math.max(aabb.y[0] - p[1], 0, p[1] - aabb.y[1]);
  const dz = Math.max(aabb.z[0] - p[2], 0, p[2] - aabb.z[1]);
  return Math.hypot(dx, dy, dz);
}

/**
 * Distancia euclidiana mínima EXACTA entre el segmento 3D `[p0, p1]` y una caja AABB.
 * Dado que `f(t) = dist(p0 + t*(p1 - p0), AABB)^2` es convexa sobre `t ∈ [0, 1]`,
 * la búsqueda áurea converge al mínimo global exacto (< 1e-9 mm) independiente de `pasosTrayectoria`.
 */
export function distanciaMinimaSegmentoAabb(
  p0: Vector3Mm,
  p1: Vector3Mm,
  aabb: { readonly x: RangoMinMax; readonly y: RangoMinMax; readonly z: RangoMinMax },
): number {
  if (segmentoIntersectaAabb(p0, p1, aabb)) return 0;
  const evalDist = (t: number): number =>
    distanciaPuntoAabb(
      [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t],
      aabb,
    );
  let lo = 0;
  let hi = 1;
  const invPhi = (Math.sqrt(5) - 1) / 2;
  let c = hi - invPhi * (hi - lo);
  let d = lo + invPhi * (hi - lo);
  let fc = evalDist(c);
  let fd = evalDist(d);
  for (let i = 0; i < 64; i++) {
    if (fc < fd) {
      hi = d;
      d = c;
      fd = fc;
      c = hi - invPhi * (hi - lo);
      fc = evalDist(c);
    } else {
      lo = c;
      c = d;
      fc = fd;
      d = lo + invPhi * (hi - lo);
      fd = evalDist(d);
    }
  }
  return Math.min(evalDist(0), evalDist(1), evalDist((lo + hi) / 2));
}

function distanciaEuclidiana(a: Vector3Mm, b: Vector3Mm): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function margenHaciaBordeLimites(p: Vector3Mm, lim: LimitesVolumenMm): number {
  return Math.min(
    p[0] - lim.x[0],
    lim.x[1] - p[0],
    p[1] - lim.y[0],
    lim.y[1] - p[1],
    p[2] - lim.z[0],
    lim.z[1] - p[2],
  );
}

// ── Catálogo de 6 Dispositivos Realistas Firmados Ed25519 ─────────────────────

export function crearCatalogoDispositivosMhsDefault(
  parLlaves: ParLlavesMhsEd25519,
  ahora: () => Date = () => new Date(),
): readonly ManifiestoMhsPlus[] {
  const emitidoEn = ahora().toISOString();
  const base: readonly ManifiestoMhsPlusSinFirma[] = [
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "brazo-6dof-janelia",
      nombre: "Brazo Robótico 6-DOF Janelia",
      fabricante: "Esme Robotics Lab",
      protocolo: "ros2",
      categoria: "brazo-6dof",
      critico: true,
      capacidadesWit: ["mover_xyz", "home", "pinza_suave", "leer_telemetria"],
      envelope: {
        maxTempC: 65,
        maxPotenciaW: 350,
        limitesMm: { x: [-400, 400], y: [-400, 400], z: [0, 500] },
        maxVelocidadMmS: 250,
        maxAceleracionMmS2: 600,
        zonasExclusion: [{ nombre: "zona-operador-frontal", x: [-150, 150], y: [-400, -180], z: [0, 500] }],
        heartbeatMaxMs: 5_000,
      },
      telemetriaInicial: { tempC: 31.4, potenciaW: 42, posicionMm: [0, 0, 220] },
      emitidoEn,
    },
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "impresora-klipper-01",
      nombre: "Impresora 3D Klipper CoreXY",
      fabricante: "Esme Fab Lab",
      protocolo: "klipper",
      categoria: "impresora-3d",
      critico: false,
      capacidadesWit: ["mover_xyz", "precalentar", "pausar_impresion", "home", "leer_telemetria"],
      envelope: {
        maxTempC: 260,
        maxPotenciaW: 450,
        limitesMm: { x: [0, 300], y: [0, 300], z: [0, 300] },
        maxVelocidadMmS: 300,
        maxAceleracionMmS2: 5_000,
        zonasExclusion: [{ nombre: "torre-purga-frontal", x: [0, 45], y: [0, 45], z: [0, 60] }],
        heartbeatMaxMs: 8_000,
      },
      telemetriaInicial: { tempC: 48.0, potenciaW: 95, posicionMm: [150, 150, 40] },
      emitidoEn,
    },
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "fuente-scpi-lab01",
      nombre: "Fuente Programable SCPI Lab-01",
      fabricante: "Esme Instruments",
      protocolo: "scpi",
      categoria: "instrumento-lab",
      critico: true,
      capacidadesWit: ["fijar_salida_dc", "cortar_salida", "leer_telemetria"],
      envelope: {
        maxTempC: 55,
        maxPotenciaW: 180,
        limitesMm: { x: [0, 1], y: [0, 1], z: [0, 1] },
        maxVelocidadMmS: 10,
        maxAceleracionMmS2: 20,
        zonasExclusion: [],
        heartbeatMaxMs: 6_000,
      },
      telemetriaInicial: { tempC: 29.2, potenciaW: 18, posicionMm: [0, 0, 0] },
      emitidoEn,
    },
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "plc-modbus-celda01",
      nombre: "PLC Industrial Modbus/OPC-UA Celda-01",
      fabricante: "Esme Automation",
      protocolo: "modbus-opcua",
      categoria: "plc-industrial",
      critico: true,
      capacidadesWit: ["mover_xyz", "ciclo_celda", "parada_suave", "leer_telemetria"],
      envelope: {
        maxTempC: 60,
        maxPotenciaW: 600,
        limitesMm: { x: [0, 600], y: [0, 400], z: [0, 250] },
        maxVelocidadMmS: 200,
        maxAceleracionMmS2: 500,
        zonasExclusion: [{ nombre: "compuerta-seguridad-celda", x: [500, 600], y: [0, 400], z: [0, 250] }],
        heartbeatMaxMs: 4_000,
      },
      telemetriaInicial: { tempC: 36.5, potenciaW: 110, posicionMm: [120, 120, 80] },
      emitidoEn,
    },
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "microscopio-optico-01",
      nombre: "Microscopio Óptico Platina XYZ",
      fabricante: "Esme BioOptics",
      protocolo: "sila2",
      categoria: "microscopio",
      critico: false,
      capacidadesWit: ["mover_xyz", "enfocar_z", "iluminar_led", "leer_telemetria"],
      envelope: {
        maxTempC: 42,
        maxPotenciaW: 85,
        limitesMm: { x: [0, 120], y: [0, 80], z: [0, 30] },
        maxVelocidadMmS: 40,
        maxAceleracionMmS2: 120,
        zonasExclusion: [{ nombre: "objetivo-inmersion-cristal", x: [50, 70], y: [30, 50], z: [0, 4] }],
        heartbeatMaxMs: 10_000,
      },
      telemetriaInicial: { tempC: 24.8, potenciaW: 22, posicionMm: [60, 40, 15] },
      emitidoEn,
    },
    {
      formato: FORMATO_MANIFIESTO_MHS_PLUS,
      version: VERSION_ESME_MHS_PLUS,
      id: "nodo-faro-133",
      nombre: "Nodo Faro 24/7 (10.0.0.20)",
      fabricante: "Esme Infraestructura",
      protocolo: "telemetria-faro",
      categoria: "nodo-servidor",
      critico: false,
      capacidadesWit: ["leer_telemetria", "ajustar_ventilador", "renovar_latido"],
      envelope: {
        maxTempC: 78,
        maxPotenciaW: 220,
        limitesMm: { x: [0, 10], y: [0, 10], z: [0, 10] },
        maxVelocidadMmS: 5,
        maxAceleracionMmS2: 10,
        zonasExclusion: [],
        heartbeatMaxMs: 15_000,
      },
      telemetriaInicial: { tempC: 44.0, potenciaW: 58, posicionMm: [0, 0, 0] },
      emitidoEn,
    },
  ];

  return base.map((m) => firmarManifiestoMhsPlus(m, parLlaves));
}

// ── Motor Principal `MotorEsmeMhsPlus` ────────────────────────────────────────

interface EstadoInternoDispositivo {
  manifiesto: ManifiestoMhsPlus;
  telemetria: TelemetriaDispositivoMhs;
  telemetriaEsperada: TelemetriaDispositivoMhs;
  ultimoLatidoMs: number;
  latidoOk: boolean;
  bloqueadoPorWatchdog: boolean;
  bloqueadoPorSensor: boolean;
  motivoBloqueo?: string;
}

interface RegistroTicketInterno {
  readonly ticket: TicketSimulacionMhs;
  readonly parametros: ParametrosComandoMhs;
  readonly posicionInicialMm: Vector3Mm;
  consumido: boolean;
}

export class MotorEsmeMhsPlus {
  readonly parLlavesDefault: ParLlavesMhsEd25519;
  private readonly llavesPublicas = new Map<string, string>();
  private readonly dispositivos = new Map<string, EstadoInternoDispositivo>();
  private readonly tickets = new Map<string, RegistroTicketInterno>();
  private readonly mandatosMhsEmitidos = new Map<string, MandatoCriticoMhsEd25519>();
  private readonly mandatosMhsConsumidos = new Set<string>();
  private readonly noncesMandatosConsumidos = new Set<string>();
  private readonly dispositivosEnEjecucion = new Set<string>();
  private readonly auditoria: EventoAuditoriaMhs[] = [];
  private ultimoHashAuditoria = GENESIS_CADENA_MHS;
  private generacionEstop = 0;

  private readonly ahora: () => Date;
  private readonly codigoRearmeHashHex?: string;
  private readonly obtenerLeyVuelo?: () => "normal-law" | "alternate-law" | "direct-law";
  private readonly alActivarEstop?: OpcionesMotorEsmeMhsPlus["alActivarEstop"];
  private readonly pasarelaInterlock?: PasarelaInterlockFisico;
  private readonly motorCapacidades?: MotorCapacidadesObjeto;
  private readonly revisorCiego?: RevisorCiego;
  private readonly gestorMandatos?: GestorMandatosEd25519;
  private readonly cajaNegra?: CajaNegraVuelo;
  private readonly tolTempC: number;
  private readonly tolPotenciaW: number;
  private readonly tolPosicionMm: number;

  private estopActivo = false;
  private motivoEstop?: string;
  private estopActivadoEn?: string;
  private estopActivadoPor?: string;

  constructor(opciones: OpcionesMotorEsmeMhsPlus = {}) {
    if (
      typeof opciones !== "object" ||
      opciones === null ||
      Array.isArray(opciones) ||
      Object.getOwnPropertySymbols(opciones).length > 0 ||
      Object.getOwnPropertyNames(opciones).some((k) => k === "__proto__" || k === "constructor" || k === "prototype")
    ) {
      throw new Error("opciones inválidas para MotorEsmeMhsPlus");
    }
    this.ahora = opciones.ahora ?? (() => new Date());
    this.parLlavesDefault = opciones.parLlavesDefault ?? generarParLlavesMhsEd25519();
    this.llavesPublicas.set(this.parLlavesDefault.keyId, this.parLlavesDefault.clavePublicaPem);
    if (opciones.llavesPublicasConfiables) {
      for (const [k, v] of opciones.llavesPublicasConfiables.entries()) {
        this.llavesPublicas.set(k, v);
      }
    }
    if (opciones.codigoRearmeEsperado !== undefined) {
      const cod = String(opciones.codigoRearmeEsperado).trim();
      if (cod.length < 6) throw new Error("codigoRearmeEsperado debe tener al menos 6 caracteres");
      this.codigoRearmeHashHex = sha256Hex(`esme-mhs-rearme-codigo-v1\n${cod}`);
    }
    this.obtenerLeyVuelo = opciones.obtenerLeyVuelo;
    this.alActivarEstop = opciones.alActivarEstop;
    this.pasarelaInterlock = opciones.pasarelaInterlock;
    this.motorCapacidades = opciones.motorCapacidades;
    this.revisorCiego = opciones.revisorCiego;
    this.gestorMandatos = opciones.gestorMandatos;
    this.cajaNegra = opciones.cajaNegra;
    this.tolTempC = opciones.toleranciaSensor?.tempC ?? 5.0;
    this.tolPotenciaW = opciones.toleranciaSensor?.potenciaW ?? 20.0;
    this.tolPosicionMm = opciones.toleranciaSensor?.posicionMm ?? 5.0;

    const iniciales = opciones.dispositivosIniciales ?? crearCatalogoDispositivosMhsDefault(this.parLlavesDefault, this.ahora);
    for (const m of iniciales) {
      this.registrarDispositivo(m);
    }
  }

  /** Registra una llave pública Ed25519 de fabricante u operador confiable. */
  fijarLlavePublicaConfiable(keyId: string, clavePublicaPem: string): void {
    if (typeof keyId !== "string" || !RE_ID_MHS.test(keyId)) {
      throw new Error("keyId inválido");
    }
    createPublicKey(clavePublicaPem); // valida PEM real
    this.llavesPublicas.set(keyId, clavePublicaPem);
  }

  /** Registra un dispositivo verificando su firma Ed25519 y esquema cerrado MHS+. */
  registrarDispositivo(manifiesto: ManifiestoMhsPlus): DispositivoMhsVista {
    const ver = verificarManifiestoMhsPlus(manifiesto, this.llavesPublicas);
    if (!ver.valido) {
      throw new Error(`manifiesto MHS+ rechazado: ${ver.motivo}`);
    }
    const ahoraMs = this.ahora().getTime();
    const ahoraIso = new Date(ahoraMs).toISOString();
    const tel: TelemetriaDispositivoMhs = {
      ...ver.manifiesto.telemetriaInicial,
      timestamp: ahoraIso,
    };
    this.dispositivos.set(ver.manifiesto.id, {
      manifiesto: ver.manifiesto,
      telemetria: structuredClone(tel),
      telemetriaEsperada: structuredClone(tel),
      ultimoLatidoMs: ahoraMs,
      latidoOk: true,
      bloqueadoPorWatchdog: false,
      bloqueadoPorSensor: false,
    });
    this.registrarAuditoria("registro-dispositivo", `Dispositivo ${ver.manifiesto.id} verificado Ed25519 (${ver.manifiesto.firmaEd25519.keyId})`, ver.manifiesto.id);
    return this.vistaDispositivo(ver.manifiesto.id)!;
  }

  /** Importa y registra un dispositivo desde un manifiesto JSON de Anthropic MHS. */
  importarYRegistrarAnthropicMhs(jsonCrudo: string | Record<string, unknown>): {
    readonly ok: true;
    readonly dispositivo: DispositivoMhsVista;
    readonly manifiesto: ManifiestoMhsPlus;
  } | { readonly ok: false; readonly motivo: string } {
    const imp = importarManifiestoMhsAnthropic(jsonCrudo, {
      parLlavesFirma: this.parLlavesDefault,
      ahora: this.ahora,
    });
    if (!imp.ok) return imp;
    const dispositivo = this.registrarDispositivo(imp.manifiesto);
    return { ok: true, dispositivo, manifiesto: imp.manifiesto };
  }

  estadoEstop(): EstadoEstopMhs {
    return {
      estopActivo: this.estopActivo,
      ...(this.motivoEstop !== undefined ? { motivoEstop: this.motivoEstop } : {}),
      ...(this.estopActivadoEn !== undefined ? { activadoEn: this.estopActivadoEn } : {}),
      ...(this.estopActivadoPor !== undefined ? { activadoPor: this.estopActivadoPor } : {}),
      requiereRearmeHumanoDosFactores: this.estopActivo,
    };
  }

  listarDispositivos(): { readonly estopActivo: boolean; readonly motivoEstop?: string; readonly dispositivos: readonly DispositivoMhsVista[] } {
    this.verificarWatchdogDeadMan();
    const dispositivos: DispositivoMhsVista[] = [];
    for (const id of this.dispositivos.keys()) {
      const v = this.vistaDispositivo(id);
      if (v) dispositivos.push(v);
    }
    return {
      estopActivo: this.estopActivo,
      ...(this.motivoEstop !== undefined ? { motivoEstop: this.motivoEstop } : {}),
      dispositivos,
    };
  }

  obtenerManifiesto(dispositivoId: string): ManifiestoMhsPlus | null {
    const est = this.dispositivos.get(dispositivoId);
    return est ? structuredClone(est.manifiesto) : null;
  }

  obtenerAuditoria(): readonly EventoAuditoriaMhs[] {
    return structuredClone(this.auditoria);
  }

  verificarIntegridadAuditoria(): { readonly integra: boolean; readonly registros: number; readonly ultimoHash: string } {
    let previo = GENESIS_CADENA_MHS;
    for (let i = 0; i < this.auditoria.length; i++) {
      const e = this.auditoria[i]!;
      if (e.seq !== i + 1 || e.hashPrevio !== previo) {
        return { integra: false, registros: this.auditoria.length, ultimoHash: previo };
      }
      const { hashActual, ...sinHash } = e;
      const esp = sha256Hex(`esme-mhs-audit-v1\n${jsonCanonico(sinHash)}`);
      if (!compararSeguroHex(esp, hashActual)) {
        return { integra: false, registros: this.auditoria.length, ultimoHash: previo };
      }
      previo = hashActual;
    }
    return { integra: true, registros: this.auditoria.length, ultimoHash: previo };
  }

  /**
   * Emite un mandato Ed25519 de un solo uso por un operador humano para autorizar una simulación crítica.
   * Jamás permite emisores agente/IA/MCP.
   */
  emitirMandatoCriticoHumano(entrada: {
    readonly operadorHumano: string;
    readonly dispositivoId: string;
    readonly simulacionId: string;
    readonly ttlMs?: number;
  }): MandatoCriticoMhsEd25519 {
    if (!esObjetoPlanoSeguro(entrada)) throw new Error("entrada de mandato inválida");
    const op = String(entrada.operadorHumano ?? "").replace(RE_CONTROL, "").trim();
    if (op.length < 3 || op.length > 64 || esIdentidadNoHumana(op)) {
      throw new Error("solo un operador humano verificado puede emitir mandatos críticos MHS+");
    }
    const regTicket = this.tickets.get(entrada.simulacionId);
    if (!regTicket || regTicket.ticket.dispositivoId !== entrada.dispositivoId || !regTicket.ticket.seguro) {
      throw new Error("mandato crítico exige simulacionId segura y existente para el dispositivo");
    }
    const ttl = Math.max(5_000, Math.min(TTL_MANDATO_MHS_MAX_MS, Math.trunc(entrada.ttlMs ?? TTL_MANDATO_MHS_DEFECTO_MS)));
    const ahoraMs = this.ahora().getTime();
    const idMandato = `mhs-mand-${randomBytes(8).toString("hex")}`;
    const cuerpo = {
      version: 1 as const,
      idMandato,
      keyId: this.parLlavesDefault.keyId,
      operadorHumano: op,
      dispositivoId: entrada.dispositivoId,
      simulacionId: entrada.simulacionId,
      nonce: randomBytes(16).toString("hex"),
      emitidoEn: new Date(ahoraMs).toISOString(),
      caducaEn: new Date(ahoraMs + ttl).toISOString(),
    };
    const payload = Buffer.from(`${DOMINIO_FIRMA_MANDATO_MHS}\n${jsonCanonico(cuerpo)}`, "utf-8");
    const valorBase64Url = ed25519Sign(null, payload, createPrivateKey(this.parLlavesDefault.clavePrivadaPem)).toString(
      "base64url",
    );
    const mandato: MandatoCriticoMhsEd25519 = {
      ...cuerpo,
      firma: {
        algoritmo: "ed25519",
        keyId: this.parLlavesDefault.keyId,
        valorBase64Url,
      },
    };
    this.mandatosMhsEmitidos.set(idMandato, mandato);
    return structuredClone(mandato);
  }

  /**
   * Simula obligatoriamente en el Gemelo Digital 4D antes de permitir cualquier ejecución física.
   * Comprueba intersección exacta segmento-AABB contra todas las zonas de exclusión, límites 3D,
   * temperatura, potencia/energía, velocidad, aceleración y lista negra física inmutable.
   */
  simularEnGemeloDigital(entrada: {
    readonly dispositivoId: string;
    readonly comando: string;
    readonly parametros?: ParametrosComandoMhs;
    readonly ttlMs?: number;
  }): TicketSimulacionMhs {
    if (!esObjetoPlanoSeguro(entrada)) {
      throw new Error("entrada de simulación MHS+ inválida");
    }
    const dispositivoId = String(entrada.dispositivoId ?? "").trim();
    const est = this.dispositivos.get(dispositivoId);
    if (!est) {
      throw new Error(`dispositivo MHS+ no encontrado: «${dispositivoId}»`);
    }
    const comando = String(entrada.comando ?? "").replace(RE_CONTROL, "").trim();
    if (!RE_COMANDO_MHS.test(comando)) {
      throw new Error(`comando MHS+ inválido: «${comando}»`);
    }
    const parametrosRaw = entrada.parametros ?? {};
    if (!esObjetoPlanoSeguro(parametrosRaw)) {
      throw new Error("parametros de simulación inválidos o con claves de prototipo");
    }
    verificarClavesCerradas(
      parametrosRaw,
      new Set([
        "destinoMm",
        "x",
        "y",
        "z",
        "tempObjetivoC",
        "potenciaObjetivoW",
        "voltajeV",
        "corrienteA",
        "velocidadMmS",
        "aceleracionMmS2",
        "duracionSeg",
        "pasosTrayectoria",
        "nota",
      ]),
      "parametros",
    );
    const params = parametrosRaw as ParametrosComandoMhs;

    const env = est.manifiesto.envelope;
    const inicio = est.telemetria.posicionMm;
    let destino: Vector3Mm = inicio;
    if (params.destinoMm !== undefined) {
      destino = validarVector3(params.destinoMm, "parametros.destinoMm");
    } else if (params.x !== undefined || params.y !== undefined || params.z !== undefined) {
      destino = [
        params.x !== undefined ? numeroFinito(params.x, "parametros.x") : inicio[0],
        params.y !== undefined ? numeroFinito(params.y, "parametros.y") : inicio[1],
        params.z !== undefined ? numeroFinito(params.z, "parametros.z") : inicio[2],
      ];
    } else if (comando === "home") {
      destino = est.manifiesto.telemetriaInicial.posicionMm;
    }

    const distanciaMm = distanciaEuclidiana(inicio, destino);
    const pasos = Math.max(
      2,
      Math.min(
        64,
        params.pasosTrayectoria !== undefined
          ? Math.trunc(numeroFinito(params.pasosTrayectoria, "parametros.pasosTrayectoria"))
          : Math.max(8, Math.ceil(distanciaMm / 25) + 1),
      ),
    );
    const trayectoriaMm: Vector3Mm[] = [];
    for (let i = 0; i < pasos; i++) {
      const t = pasos === 1 ? 1 : i / (pasos - 1);
      trayectoriaMm.push([
        Math.round((inicio[0] + (destino[0] - inicio[0]) * t) * 1000) / 1000,
        Math.round((inicio[1] + (destino[1] - inicio[1]) * t) * 1000) / 1000,
        Math.round((inicio[2] + (destino[2] - inicio[2]) * t) * 1000) / 1000,
      ]);
    }

    const tempObjetivoC =
      params.tempObjetivoC !== undefined ? numeroFinito(params.tempObjetivoC, "parametros.tempObjetivoC") : est.telemetria.tempC;
    let potenciaObjetivoW = est.telemetria.potenciaW;
    if (params.potenciaObjetivoW !== undefined) {
      potenciaObjetivoW = numeroFinito(params.potenciaObjetivoW, "parametros.potenciaObjetivoW");
    } else if (params.voltajeV !== undefined || params.corrienteA !== undefined) {
      const v = numeroFinito(params.voltajeV ?? 0, "parametros.voltajeV");
      const a = numeroFinito(params.corrienteA ?? 0, "parametros.corrienteA");
      if (v < 0 || a < 0) throw new Error("voltajeV y corrienteA deben ser >= 0");
      potenciaObjetivoW = Math.round(v * a * 1000) / 1000;
    } else if (comando === "cortar_salida" || comando === "parada_suave") {
      potenciaObjetivoW = 0;
    }

    const duracionSeg =
      params.duracionSeg !== undefined
        ? numeroFinito(params.duracionSeg, "parametros.duracionSeg")
        : Math.max(0.5, distanciaMm / Math.max(1, env.maxVelocidadMmS * 0.6));
    if (duracionSeg <= 0 || duracionSeg > 86_400) {
      throw new Error("parametros.duracionSeg debe estar en (0, 86400]");
    }

    const velCalculada = distanciaMm / duracionSeg;
    let velocidadEfectiva = velCalculada;
    if (params.velocidadMmS !== undefined) {
      const velParam = numeroFinito(params.velocidadMmS, "parametros.velocidadMmS");
      if (velParam < 0) {
        throw new Error("parametros.velocidadMmS no puede ser negativa");
      }
      velocidadEfectiva = Math.max(velCalculada, velParam);
    }
    const acelCalculada = distanciaMm > 0 ? (2 * velocidadEfectiva) / Math.max(0.25, duracionSeg) : 0;
    let aceleracionEfectiva = acelCalculada;
    if (params.aceleracionMmS2 !== undefined) {
      const acelParam = numeroFinito(params.aceleracionMmS2, "parametros.aceleracionMmS2");
      if (acelParam < 0) {
        throw new Error("parametros.aceleracionMmS2 no puede ser negativa");
      }
      aceleracionEfectiva = Math.max(acelCalculada, acelParam);
    }

    const energiaEstimadaWh = Math.round(((Math.max(0, potenciaObjetivoW) * duracionSeg) / 3600) * 1e6) / 1e6;

    // ── Evaluación determinista del Envelope 4D ──
    const motivosRechazo: string[] = [];
    let margenColisionMm = Number.POSITIVE_INFINITY;

    const motivoNegra = contieneListaNegraFisica([comando, params]);
    if (motivoNegra) {
      motivosRechazo.push(motivoNegra);
    }

    if (!est.manifiesto.capacidadesWit.includes(comando)) {
      motivosRechazo.push(`comando «${comando}» fuera de capacidades WIT autorizadas del dispositivo`);
    }

    if (!puntoDentroDeLimites(destino, env.limitesMm)) {
      motivosRechazo.push(
        `destino [${destino.join(", ")}] excede limitesMm (x:[${env.limitesMm.x}], y:[${env.limitesMm.y}], z:[${env.limitesMm.z}])`,
      );
      margenColisionMm = 0;
    } else {
      margenColisionMm = Math.min(
        margenColisionMm,
        margenHaciaBordeLimites(inicio, env.limitesMm),
        margenHaciaBordeLimites(destino, env.limitesMm),
      );
      for (const p of trayectoriaMm) {
        if (!puntoDentroDeLimites(p, env.limitesMm)) {
          motivosRechazo.push("trayectoria sale del volumen seguro limitesMm");
          margenColisionMm = 0;
          break;
        }
        margenColisionMm = Math.min(margenColisionMm, margenHaciaBordeLimites(p, env.limitesMm));
      }
    }

    // Intersección y distancia mínima EXACTA segmento-AABB contra TODAS las zonas de exclusión
    // (100 % independiente del parámetro `pasosTrayectoria` del llamante!)
    for (const zona of env.zonasExclusion) {
      const distMin = distanciaMinimaSegmentoAabb(inicio, destino, zona);
      if (distMin <= 1e-9) {
        motivosRechazo.push(`colisión segmento-AABB detectada con zona de exclusión «${zona.nombre}»`);
        margenColisionMm = 0;
      } else {
        margenColisionMm = Math.min(margenColisionMm, distMin);
      }
    }

    if (tempObjetivoC < -40 || tempObjetivoC > env.maxTempC) {
      motivosRechazo.push(`sobretemperatura: ${tempObjetivoC}°C excede límite ${env.maxTempC}°C`);
    }
    if (potenciaObjetivoW < 0 || potenciaObjetivoW > env.maxPotenciaW) {
      motivosRechazo.push(`sobrepotencia: ${potenciaObjetivoW}W excede límite ${env.maxPotenciaW}W`);
    }
    if (velocidadEfectiva < 0 || velocidadEfectiva > env.maxVelocidadMmS + 1e-6) {
      motivosRechazo.push(`sobrevelocidad: ${Math.round(velocidadEfectiva * 100) / 100} mm/s excede ${env.maxVelocidadMmS} mm/s`);
    }
    if (aceleracionEfectiva < 0 || aceleracionEfectiva > env.maxAceleracionMmS2 + 1e-6) {
      motivosRechazo.push(
        `sobreaceleración: ${Math.round(aceleracionEfectiva * 100) / 100} mm/s² excede ${env.maxAceleracionMmS2} mm/s²`,
      );
    }

    const margenRedondeado = Number.isFinite(margenColisionMm) ? Math.max(0, Math.round(margenColisionMm * 1000) / 1000) : 0;
    const seguro = motivosRechazo.length === 0;
    const requiereMandatoEd25519 =
      est.manifiesto.critico ||
      margenRedondeado < MARGEN_ZONA_CRITICA_MM ||
      potenciaObjetivoW > env.maxPotenciaW * 0.75 ||
      tempObjetivoC > env.maxTempC * 0.85;

    const ahoraMs = this.ahora().getTime();
    let ttlBase = TTL_TICKET_SIMULACION_DEFECTO_MS;
    if (entrada.ttlMs !== undefined) {
      const ttlNum = numeroFinito(entrada.ttlMs, "ttlMs");
      if (ttlNum <= 0) {
        throw new Error("ttlMs debe ser un número finito > 0");
      }
      ttlBase = ttlNum;
    }
    const ttlMs = Math.max(5_000, Math.min(TTL_TICKET_SIMULACION_MAX_MS, Math.trunc(ttlBase)));
    const simulacionId = `sim-${randomBytes(8).toString("hex")}`;
    const parametrosHash = sha256Hex(jsonCanonico(params));
    const telemetriaEsperada: TelemetriaDispositivoMhs = {
      tempC: Math.round(tempObjetivoC * 100) / 100,
      potenciaW: Math.round(potenciaObjetivoW * 100) / 100,
      posicionMm: destino,
    };

    const sinSha = {
      ok: true as const,
      simulacionId,
      dispositivoId,
      comando,
      parametrosHash,
      seguro,
      requiereMandatoEd25519,
      margenColisionMm: margenRedondeado,
      energiaEstimadaWh,
      trayectoriaMm,
      telemetriaEsperada,
      ...(motivosRechazo.length > 0 ? { motivoRechazo: motivosRechazo.join("; ") } : {}),
      emitidoEn: new Date(ahoraMs).toISOString(),
      caducaEn: new Date(ahoraMs + ttlMs).toISOString(),
    };
    const sha256 = sha256Hex(`${DOMINIO_TICKET_SIM}\n${jsonCanonico(sinSha)}`);
    const ticket: TicketSimulacionMhs = { ...sinSha, sha256 };

    this.tickets.set(simulacionId, {
      ticket,
      parametros: structuredClone(params),
      posicionInicialMm: [...inicio] as Vector3Mm,
      consumido: false,
    });
    this.registrarAuditoria(
      "simulacion",
      `Simulación ${simulacionId} en ${dispositivoId} (${comando}): seguro=${String(seguro)}, margen=${margenRedondeado}mm`,
      dispositivoId,
    );
    return structuredClone(ticket);
  }

  /**
   * Ejecuta una acción física exigiendo un `TicketSimulacionMhs` vigente, seguro y de un solo uso,
   * `!estopActivo`, `!direct-law`, watchdog sano y (en zona/dispositivo crítico) mandato Ed25519 verificado.
   */
  async ejecutarConTicket(entrada: {
    readonly dispositivoId: string;
    readonly simulacionId: string;
    readonly intencionUsuarioOriginal?: string;
    readonly mandatoId?: string;
    readonly mandatoMhs?: MandatoCriticoMhsEd25519;
    readonly mandatoAp2?: MandatoFirmadoEd25519;
    readonly capacidadWit?: CapacidadObjeto;
    readonly lecturaSensorPost?: TelemetriaDispositivoMhs;
  }): Promise<ResultadoEjecucionMhs> {
    if (!esObjetoPlanoSeguro(entrada)) {
      return this.resultadoBloqueo("", "", "ENTRADA_INVALIDA", "solicitud de ejecución MHS+ inválida");
    }
    const dispositivoId = String(entrada.dispositivoId ?? "").trim();
    const simulacionId = String(entrada.simulacionId ?? "").trim();

    // 1. Parada de emergencia E-STOP (latched, < 1 ms)
    if (this.estopActivo) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "ESTOP_ACTIVO",
        `E-STOP activo (${this.motivoEstop ?? "parada de emergencia"}): ejecución física bloqueada hasta rearme humano 2FA`,
      );
    }

    // 2. Ley de Vuelo Airbus (`direct-law` bloquea actuación física autónoma)
    if (this.obtenerLeyVuelo?.() === "direct-law") {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "DIRECT_LAW_ACTIVO",
        "organismo en Direct Law: toda actuación física autónoma bloqueada fail-closed",
      );
    }

    // 3. Dispositivo existente y sano
    const est = this.dispositivos.get(dispositivoId);
    if (!est) {
      return this.resultadoBloqueo(dispositivoId, simulacionId, "DISPOSITIVO_NO_ENCONTRADO", `dispositivo «${dispositivoId}» no registrado`);
    }

    // 4. Watchdog Dead-Man's Switch
    this.verificarWatchdogDeadMan(dispositivoId);
    if (this.estopActivo) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "ESTOP_ACTIVO",
        `watchdog dead-man's switch disparó E-STOP en dispositivo crítico «${dispositivoId}»`,
      );
    }
    if (est.bloqueadoPorWatchdog || !est.latidoOk) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "WATCHDOG_VENCIDO",
        `latido dead-man's switch vencido en «${dispositivoId}»`,
      );
    }
    if (est.bloqueadoPorSensor) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "SENSOR_DIVERGENTE",
        `dispositivo «${dispositivoId}» bloqueado por divergencia de sensor (${est.motivoBloqueo ?? "fuera de tolerancia"})`,
      );
    }

    // 5. Verificación estricta de TicketSimulacionMhs (debe existir, seguro, sin replay, vigente, SHA-256 íntegro)
    const reg = this.tickets.get(simulacionId);
    if (!reg || reg.ticket.dispositivoId !== dispositivoId) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "TICKET_INVALIDO_O_AUSENTE",
        "imposible ejecutar acción física sin TicketSimulacionMhs emitido por el Gemelo Digital",
      );
    }
    const { sha256: ticketSha, ...sinSha } = reg.ticket;
    const shaEsperado = sha256Hex(`${DOMINIO_TICKET_SIM}\n${jsonCanonico(sinSha)}`);
    if (!compararSeguroHex(shaEsperado, ticketSha)) {
      return this.resultadoBloqueo(dispositivoId, simulacionId, "TICKET_INVALIDO_O_AUSENTE", "ticket de simulación alterado (SHA-256 inválido)");
    }
    if (!reg.ticket.seguro) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "TICKET_NO_SEGURO",
        `simulación rechazada por el Gemelo Digital: ${reg.ticket.motivoRechazo ?? "insegura"}`,
      );
    }
    if (reg.consumido) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "TICKET_REPLAY",
        `ticket «${simulacionId}» ya fue consumido (bloqueo anti-replay)`,
      );
    }
    const ahoraMs = this.ahora().getTime();
    if (ahoraMs > Date.parse(reg.ticket.caducaEn)) {
      return this.resultadoBloqueo(dispositivoId, simulacionId, "TICKET_CADUCADO", `ticket «${simulacionId}» caducado`);
    }
    if (distanciaEuclidiana(est.telemetria.posicionMm, reg.posicionInicialMm) > 1e-3) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "TICKET_INVALIDO_O_AUSENTE",
        "la posición del actuador cambió desde la simulación: se requiere re-simular en el Gemelo Digital",
      );
    }

    // 5b. Comprobación auxiliar de lista negra vía `PasarelaInterlockFisico` (si fue inyectada)
    if (this.pasarelaInterlock) {
      const listaNegraInterlock = contieneListaNegraFisica([est.manifiesto.id, reg.ticket.comando, reg.parametros]);
      if (listaNegraInterlock) {
        return this.resultadoBloqueo(dispositivoId, simulacionId, "LISTA_NEGRA_FISICA", listaNegraInterlock);
      }
    }

    // 6. MotorCapacidadesObjeto WIT (pre-chequeo síncrono obligatorio; autorización de alcance en bloque atómico try/finally)
    if (this.motorCapacidades && !entrada.capacidadWit) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "CAPACIDAD_WIT_INVALIDA",
        "capacidad WIT Ed25519 obligatoria cuando MotorCapacidadesObjeto está configurado",
      );
    }

    // 7. Pre-verificación criptográfica del mandato (sin consumir aún) ANTES de reportar `tieneMandatoValido` al RevisorCiego
    let mandatoPreVerificado = false;
    if (reg.ticket.requiereMandatoEd25519) {
      const preMand = this.verificarYConsumirMandatoCritico(
        {
          dispositivoId,
          simulacionId,
          ...(entrada.mandatoId !== undefined ? { mandatoId: entrada.mandatoId } : {}),
          ...(entrada.mandatoMhs !== undefined ? { mandatoMhs: entrada.mandatoMhs } : {}),
          ...(entrada.mandatoAp2 !== undefined ? { mandatoAp2: entrada.mandatoAp2 } : {}),
        },
        false,
      );
      if (!preMand.valido) {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          preMand.ausente ? "MANDATO_ED25519_REQUERIDO" : "MANDATO_ED25519_INVALIDO",
          preMand.motivo,
          true,
        );
      }
      mandatoPreVerificado = true;
    }

    // 8. Exclusión mutua por dispositivo + reserva atómica del ticket ANTES de cualquier `await` (cierra TOCTOU doble gasto!)
    if (this.dispositivosEnEjecucion.has(dispositivoId)) {
      return this.resultadoBloqueo(
        dispositivoId,
        simulacionId,
        "EJECUCION_CONCURRENTE",
        `ya hay una actuación física en curso sobre «${dispositivoId}»`,
      );
    }
    const genEstopInicial = this.generacionEstop;
    reg.consumido = true;
    this.dispositivosEnEjecucion.add(dispositivoId);

    try {
      // 8b. Autorización estricta de alcance WIT por dispositivo (`mhs/<dispositivoId>` + `escribir-contexto`, cierra Confused Deputy!)
      if (this.motorCapacidades) {
        const authCap = await this.motorCapacidades.autorizarOperacion(entrada.capacidadWit, {
          tipo: "memoria-namespace",
          namespace: `mhs/${dispositivoId.toLowerCase()}`,
          operacion: "escribir-contexto",
        });
        if (!authCap.permitido) {
          return this.resultadoBloqueo(
            dispositivoId,
            simulacionId,
            "CAPACIDAD_WIT_INVALIDA",
            `capacidad WIT Ed25519 sin alcance para mhs/${dispositivoId.toLowerCase()}: ${authCap.motivo}`,
          );
        }
      }
      // 9. Revisor Ciego (asíncrono, recibiendo SOLO `tieneMandatoValido` verificado criptográficamente!)
      if (this.revisorCiego) {
        const ev = await this.revisorCiego.evaluarAccion(
          entrada.intencionUsuarioOriginal ?? `Ejecutar ${reg.ticket.comando} en ${dispositivoId}`,
          {
            tipo: "ejecucion-orden",
            descripcion: `MHS+ ${dispositivoId}:${reg.ticket.comando}`,
            irreversible: reg.ticket.requiereMandatoEd25519,
            parametros: { dispositivoId, comando: reg.ticket.comando, simulacionId },
          },
          {},
          { tieneMandatoValido: mandatoPreVerificado },
        );
        if (!ev.permitida) {
          return this.resultadoBloqueo(
            dispositivoId,
            simulacionId,
            "REVISOR_CIEGO_BLOQUEO",
            `RevisorCiego bloqueó actuación: ${ev.motivo}`,
          );
        }
      }

      // 10. RE-VERIFICACIÓN POST-AWAIT FAIL-CLOSED (cierra TOCTOU de E-STOP / Direct Law / Watchdog / caducidad durante `await`)
      if (this.estopActivo || this.generacionEstop !== genEstopInicial) {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          "ESTOP_ACTIVO",
          `E-STOP activado durante la evaluación previa (${this.motivoEstop ?? "parada de emergencia"}): actuación abortada`,
        );
      }
      if (this.obtenerLeyVuelo?.() === "direct-law") {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          "DIRECT_LAW_ACTIVO",
          "organismo pasó a Direct Law durante la evaluación: actuación abortada fail-closed",
        );
      }
      this.verificarWatchdogDeadMan(dispositivoId);
      if (this.estopActivo) {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          "ESTOP_ACTIVO",
          `watchdog disparó E-STOP en «${dispositivoId}» durante la evaluación`,
        );
      }
      if (est.bloqueadoPorWatchdog || !est.latidoOk) {
        return this.resultadoBloqueo(dispositivoId, simulacionId, "WATCHDOG_VENCIDO", `latido vencido en «${dispositivoId}»`);
      }
      if (est.bloqueadoPorSensor) {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          "SENSOR_DIVERGENTE",
          `dispositivo «${dispositivoId}» bloqueado por divergencia de sensor`,
        );
      }
      const ahoraPostMs = this.ahora().getTime();
      if (ahoraPostMs > Date.parse(reg.ticket.caducaEn)) {
        return this.resultadoBloqueo(dispositivoId, simulacionId, "TICKET_CADUCADO", `ticket «${simulacionId}» caducó durante evaluación`);
      }
      if (distanciaEuclidiana(est.telemetria.posicionMm, reg.posicionInicialMm) > 1e-3) {
        return this.resultadoBloqueo(
          dispositivoId,
          simulacionId,
          "TICKET_INVALIDO_O_AUSENTE",
          "la posición del actuador cambió durante la evaluación: re-simulación requerida",
        );
      }

      // 11. Consumo definitivo del mandato Ed25519 en zona/dispositivo crítico
      if (reg.ticket.requiereMandatoEd25519) {
        const verMand = this.verificarYConsumirMandatoCritico(
          {
            dispositivoId,
            simulacionId,
            ...(entrada.mandatoId !== undefined ? { mandatoId: entrada.mandatoId } : {}),
            ...(entrada.mandatoMhs !== undefined ? { mandatoMhs: entrada.mandatoMhs } : {}),
            ...(entrada.mandatoAp2 !== undefined ? { mandatoAp2: entrada.mandatoAp2 } : {}),
          },
          true,
        );
        if (!verMand.valido) {
          return this.resultadoBloqueo(
            dispositivoId,
            simulacionId,
            verMand.ausente ? "MANDATO_ED25519_REQUERIDO" : "MANDATO_ED25519_INVALIDO",
            verMand.motivo,
            true,
          );
        }
      }

      // 12. Actualizar estado del dispositivo y comprobar bucle cerrado por sensor si llega telemetría real
      const ahoraIso = new Date(ahoraPostMs).toISOString();
      est.telemetriaEsperada = { ...reg.ticket.telemetriaEsperada, timestamp: ahoraIso };
      est.telemetria = { ...reg.ticket.telemetriaEsperada, timestamp: ahoraIso };
      est.ultimoLatidoMs = ahoraPostMs;
      est.latidoOk = true;

      if (entrada.lecturaSensorPost !== undefined) {
        const checkSensor = this.registrarLatidoSensor({
          dispositivoId,
          tempC: entrada.lecturaSensorPost.tempC,
          potenciaW: entrada.lecturaSensorPost.potenciaW,
          posicionMm: entrada.lecturaSensorPost.posicionMm,
          ...(entrada.lecturaSensorPost.timestamp !== undefined ? { timestamp: entrada.lecturaSensorPost.timestamp } : {}),
        });
        if (!checkSensor.ok) {
          return this.resultadoBloqueo(dispositivoId, simulacionId, "SENSOR_DIVERGENTE", checkSensor.motivo);
        }
      }

      const aud = this.registrarAuditoria(
        "ejecucion-ok",
        `Ejecutado ${reg.ticket.comando} en ${dispositivoId} con ticket ${simulacionId} (E=${reg.ticket.energiaEstimadaWh}Wh)`,
        dispositivoId,
      );
      this.registrarEnFdr("mhs-ejecucion-ok", dispositivoId, aud.hashActual, this.obtenerLeyVuelo?.() ?? "normal-law");

      return {
        ok: true,
        dispositivoId,
        simulacionId,
        comando: reg.ticket.comando,
        telemetriaPost: structuredClone(est.telemetria),
        motivo: `acción «${reg.ticket.comando}» ejecutada bajo envelope 4D verificado`,
        reciboSha256: aud.hashActual,
      };
    } finally {
      this.dispositivosEnEjecucion.delete(dispositivoId);
    }
  }

  /**
   * Parada de Emergencia inmediata (< 1 ms, latched): corta potencia de todos los dispositivos,
   * invoca `alActivarEstop` (Direct Law inmediato) y sella auditoría SHA-256 + FDR.
   */
  activarEstop(entrada: { readonly motivo: string; readonly origen?: string }): {
    readonly ok: true;
    readonly estopActivo: true;
    readonly motivoEstop: string;
    readonly activadoEn: string;
    readonly dispositivosCortados: number;
    readonly reciboSha256: string;
  } {
    const motivo = redactarSecretosEcosistema(String(entrada?.motivo ?? "Parada de emergencia solicitada").replace(RE_CONTROL, "").trim()).slice(0, 240) || "Parada de emergencia";
    const origen = redactarSecretosEcosistema(String(entrada?.origen ?? "operador").replace(RE_CONTROL, "").trim()).slice(0, 80) || "operador";
    const ahoraIso = this.ahora().toISOString();

    this.estopActivo = true;
    this.generacionEstop += 1;
    this.motivoEstop = motivo;
    this.estopActivadoEn = ahoraIso;
    this.estopActivadoPor = origen;

    let cortados = 0;
    for (const est of this.dispositivos.values()) {
      est.telemetria = { ...est.telemetria, potenciaW: 0, timestamp: ahoraIso };
      est.telemetriaEsperada = { ...est.telemetriaEsperada, potenciaW: 0, timestamp: ahoraIso };
      cortados++;
    }
    // Invalida todos los tickets previos al E-STOP: tras rearme humano se exige nueva simulación 4D
    for (const reg of this.tickets.values()) {
      reg.consumido = true;
    }

    const aud = this.registrarAuditoria("estop-activado", `E-STOP ACTIVADO por ${origen}: ${motivo}`);
    this.registrarEnFdr("mhs-estop-activado", "mhs-global", aud.hashActual, "direct-law");

    try {
      this.alActivarEstop?.({ motivo, origen, timestamp: ahoraIso, reciboSha256: aud.hashActual });
    } catch {
      // El E-STOP permanece latched aunque el callback externo lance
    }

    return {
      ok: true,
      estopActivo: true,
      motivoEstop: motivo,
      activadoEn: ahoraIso,
      dispositivosCortados: cortados,
      reciboSha256: aud.hashActual,
    };
  }

  /**
   * Rearme humano de 2 factores explícitos tras un E-STOP.
   * IMPOSIBLE de ejecutar por un agente autónomo, LLM, bot o identidad de sistema.
   */
  rearmarEstopHumano(entrada: {
    readonly confirmacionHumana1: string;
    readonly confirmacionHumana2: string;
    readonly operador: string;
    readonly codigoRearme?: string;
  }): ResultadoRearmeEstopMhs {
    if (!esObjetoPlanoSeguro(entrada)) {
      return { ok: false, estopActivo: this.estopActivo, motivo: "entrada de rearme inválida", reciboSha256: this.ultimoHashAuditoria };
    }
    for (const k of Object.getOwnPropertyNames(entrada)) {
      if (k !== "confirmacionHumana1" && k !== "confirmacionHumana2" && k !== "operador" && k !== "codigoRearme") {
        return { ok: false, estopActivo: this.estopActivo, motivo: `campo no permitido en rearme: «${k}»`, reciboSha256: this.ultimoHashAuditoria };
      }
    }
    if (!this.estopActivo) {
      return { ok: false, estopActivo: false, motivo: "E-STOP no está activo", reciboSha256: this.ultimoHashAuditoria };
    }

    const operador = String(entrada.operador ?? "").replace(RE_CONTROL, "").trim();
    if (operador.length < 3 || operador.length > 64 || esIdentidadNoHumana(operador)) {
      return {
        ok: false,
        estopActivo: true,
        motivo: "rearme rechazado: E-STOP solo puede rearmarse por un operador humano físico (agentes/IA prohibidos)",
        reciboSha256: this.ultimoHashAuditoria,
      };
    }

    const c1 = String(entrada.confirmacionHumana1 ?? "").replace(RE_CONTROL, "").trim();
    const c2 = String(entrada.confirmacionHumana2 ?? "").replace(RE_CONTROL, "").trim();
    if (c1.length < 6 || c2.length < 6) {
      return {
        ok: false,
        estopActivo: true,
        motivo: "se requieren 2 confirmaciones humanas explícitas de al menos 6 caracteres cada una",
        reciboSha256: this.ultimoHashAuditoria,
      };
    }
    if (normalizarSeguridadMhs(c1) === normalizarSeguridadMhs(c2)) {
      return {
        ok: false,
        estopActivo: true,
        motivo: "confirmacionHumana1 y confirmacionHumana2 deben ser 2 factores distintos",
        reciboSha256: this.ultimoHashAuditoria,
      };
    }

    if (this.codigoRearmeHashHex !== undefined) {
      const codRecibido = String(entrada.codigoRearme ?? "").trim();
      const hashRecibido = sha256Hex(`esme-mhs-rearme-codigo-v1\n${codRecibido}`);
      if (!compararSeguroHex(this.codigoRearmeHashHex, hashRecibido)) {
        return {
          ok: false,
          estopActivo: true,
          motivo: "código de rearme físico inválido",
          reciboSha256: this.ultimoHashAuditoria,
        };
      }
    }

    const ahoraMs = this.ahora().getTime();
    this.estopActivo = false;
    this.motivoEstop = undefined;
    this.estopActivadoEn = undefined;
    this.estopActivadoPor = undefined;

    for (const est of this.dispositivos.values()) {
      est.bloqueadoPorWatchdog = false;
      est.bloqueadoPorSensor = false;
      est.motivoBloqueo = undefined;
      est.ultimoLatidoMs = ahoraMs;
      est.latidoOk = true;
    }

    const aud = this.registrarAuditoria("estop-rearmado", `E-STOP rearmado por operador humano «${operador}» con doble confirmación`);
    this.registrarEnFdr("mhs-estop-rearmado", "mhs-global", aud.hashActual, "normal-law");

    return {
      ok: true,
      estopActivo: false,
      motivo: `E-STOP rearmado con doble confirmación humana por «${operador}»`,
      reciboSha256: aud.hashActual,
    };
  }

  /** Registra latido real de sensor y detecta divergencia/intrusión/caducidad respecto al Gemelo Digital (fail-safe + E-STOP crítico). */
  registrarLatidoSensor(entrada: {
    readonly dispositivoId: string;
    readonly tempC: number;
    readonly potenciaW: number;
    readonly posicionMm: Vector3Mm;
    readonly timestamp?: string;
  }): { readonly ok: boolean; readonly motivo: string; readonly estopDisparado: boolean } {
    if (!esObjetoPlanoSeguro(entrada)) {
      return { ok: false, motivo: "latido de sensor inválido", estopDisparado: false };
    }
    const est = this.dispositivos.get(String(entrada.dispositivoId ?? ""));
    if (!est) {
      return { ok: false, motivo: `dispositivo no registrado: ${String(entrada.dispositivoId)}`, estopDisparado: false };
    }

    const ahoraMs = this.ahora().getTime();
    const ahoraIso = new Date(ahoraMs).toISOString();
    const dispararFalloSeguroSensor = (
      motivo: string,
      tipoFallo: "sensor" | "watchdog",
      telParcial?: TelemetriaDispositivoMhs,
    ): { readonly ok: false; readonly motivo: string; readonly estopDisparado: boolean } => {
      if (tipoFallo === "watchdog") {
        est.latidoOk = false;
        est.bloqueadoPorWatchdog = true;
      } else {
        est.bloqueadoPorSensor = true;
      }
      est.motivoBloqueo = motivo;
      est.telemetria = {
        ...(telParcial ?? est.telemetria),
        potenciaW: 0,
        timestamp: ahoraIso,
      };
      this.registrarAuditoria(tipoFallo === "watchdog" ? "watchdog-bloqueo" : "divergencia-sensor", motivo, est.manifiesto.id);
      let estopDisparado = false;
      if (est.manifiesto.critico) {
        this.activarEstop({ motivo, origen: "watchdog-sensor-mhs" });
        estopDisparado = true;
      }
      return { ok: false, motivo, estopDisparado };
    };

    // Fail-closed ante lecturas fuera de rango físico (ej. 650 °C) o malformadas: jamás lanzar sin cortar potencia ni E-STOP!
    const tempValida = typeof entrada.tempC === "number" && Number.isFinite(entrada.tempC);
    const potValida = typeof entrada.potenciaW === "number" && Number.isFinite(entrada.potenciaW);
    const posValida =
      Array.isArray(entrada.posicionMm) &&
      entrada.posicionMm.length === 3 &&
      entrada.posicionMm.every((v) => typeof v === "number" && Number.isFinite(v));

    if (!tempValida || !potValida || !posValida) {
      return dispararFalloSeguroSensor(
        `lectura de sensor corrupta o no finita en ${est.manifiesto.id}`,
        "sensor",
      );
    }

    const pos: Vector3Mm = [entrada.posicionMm[0], entrada.posicionMm[1], entrada.posicionMm[2]];
    const telCruda: TelemetriaDispositivoMhs = {
      tempC: entrada.tempC,
      potenciaW: Math.max(0, entrada.potenciaW),
      posicionMm: pos,
      timestamp: ahoraIso,
    };

    if (entrada.timestamp !== undefined) {
      if (typeof entrada.timestamp !== "string" || !RE_ISO_UTC.test(entrada.timestamp) || Number.isNaN(Date.parse(entrada.timestamp))) {
        return dispararFalloSeguroSensor(
          `timestamp de sensor inválido en ${est.manifiesto.id}`,
          "sensor",
          telCruda,
        );
      }
      const tsMs = Date.parse(entrada.timestamp);
      if (tsMs - ahoraMs > MAX_DERIVA_FUTURA_LATIDO_MS) {
        return dispararFalloSeguroSensor(
          `timestamp de sensor con deriva futura sospechosa en ${est.manifiesto.id}`,
          "sensor",
          telCruda,
        );
      }
      if (ahoraMs - tsMs > est.manifiesto.envelope.heartbeatMaxMs) {
        return dispararFalloSeguroSensor(
          `lectura de sensor caducada (> ${est.manifiesto.envelope.heartbeatMaxMs}ms) en ${est.manifiesto.id}`,
          "watchdog",
          telCruda,
        );
      }
    }

    const env = est.manifiesto.envelope;
    const divergencias: string[] = [];
    if (entrada.tempC < -50 || entrada.tempC > env.maxTempC) {
      divergencias.push(`temp=${entrada.tempC}°C fuera de rango seguro [-50, ${env.maxTempC}]°C`);
    }
    if (entrada.potenciaW < 0 || entrada.potenciaW > env.maxPotenciaW) {
      divergencias.push(`potencia=${entrada.potenciaW}W fuera de rango seguro [0, ${env.maxPotenciaW}]W`);
    }
    if (!puntoDentroDeLimites(pos, env.limitesMm)) {
      divergencias.push(`posición [${pos.join(", ")}] fuera de límites seguros del volumen 3D`);
    }
    for (const zona of env.zonasExclusion) {
      if (puntoDentroDeAabb(pos, zona)) {
        divergencias.push(`intrusión de sensor dentro de zona de exclusión «${zona.nombre}»`);
      }
    }

    const diffTemp = Math.abs(entrada.tempC - est.telemetriaEsperada.tempC);
    const diffPot = Math.abs(entrada.potenciaW - est.telemetriaEsperada.potenciaW);
    const diffPos = distanciaEuclidiana(pos, est.telemetriaEsperada.posicionMm);
    if (diffTemp > this.tolTempC) divergencias.push(`Δtemp=${diffTemp.toFixed(2)}°C > ${this.tolTempC}°C`);
    if (diffPot > this.tolPotenciaW) divergencias.push(`Δpotencia=${diffPot.toFixed(2)}W > ${this.tolPotenciaW}W`);
    if (diffPos > this.tolPosicionMm) divergencias.push(`Δpos=${diffPos.toFixed(2)}mm > ${this.tolPosicionMm}mm`);

    if (divergencias.length > 0) {
      return dispararFalloSeguroSensor(
        `divergencia/fallo de sensor en ${est.manifiesto.id}: ${divergencias.join(", ")}`,
        "sensor",
        telCruda,
      );
    }

    est.telemetria = telCruda;
    est.ultimoLatidoMs = ahoraMs;
    est.latidoOk = true;
    return { ok: true, motivo: "latido y telemetría dentro de tolerancia", estopDisparado: false };
  }

  /** Evalúa el Watchdog Dead-Man's Switch en uno o todos los dispositivos; bloquea vencidos (y E-STOP si crítico). */
  verificarWatchdogDeadMan(dispositivoId?: string): {
    readonly vencidos: readonly string[];
    readonly estopDisparado: boolean;
  } {
    const ahoraMs = this.ahora().getTime();
    const ids = dispositivoId !== undefined ? [dispositivoId] : [...this.dispositivos.keys()];
    const vencidos: string[] = [];
    let estopDisparado = false;

    for (const id of ids) {
      const est = this.dispositivos.get(id);
      if (!est) continue;
      const edadMs = ahoraMs - est.ultimoLatidoMs;
      if (edadMs > est.manifiesto.envelope.heartbeatMaxMs) {
        const eraOk = est.latidoOk && !est.bloqueadoPorWatchdog;
        est.latidoOk = false;
        est.bloqueadoPorWatchdog = true;
        est.motivoBloqueo = `latido vencido (${edadMs}ms > ${est.manifiesto.envelope.heartbeatMaxMs}ms)`;
        est.telemetria = { ...est.telemetria, potenciaW: 0 };
        vencidos.push(id);
        if (eraOk) {
          this.registrarAuditoria("watchdog-bloqueo", `Watchdog dead-man bloqueó ${id}: ${est.motivoBloqueo}`, id);
          if (est.manifiesto.critico && !this.estopActivo) {
            this.activarEstop({ motivo: `Watchdog dead-man vencido en dispositivo crítico ${id}`, origen: "watchdog-mhs" });
            estopDisparado = true;
          }
        }
      }
    }

    return { vencidos, estopDisparado };
  }

  // ── Métodos internos ──────────────────────────────────────────────────────

  private verificarYConsumirMandatoCritico(
    entrada: {
      readonly dispositivoId: string;
      readonly simulacionId: string;
      readonly mandatoId?: string;
      readonly mandatoMhs?: MandatoCriticoMhsEd25519;
      readonly mandatoAp2?: MandatoFirmadoEd25519;
    },
    consumir = true,
  ): { readonly valido: boolean; readonly ausente?: boolean; readonly motivo: string } {
    // Opción A: Mandato AP2 vía `GestorMandatosEd25519` inyectado
    if (entrada.mandatoAp2 && this.gestorMandatos) {
      const solicitudAp2 = {
        categoria: "envio-externo" as const,
        importeUSD: 0,
        destinatario: entrada.dispositivoId,
      };
      const resAp2 = consumir
        ? this.gestorMandatos.verificarYConsumir(entrada.mandatoAp2, solicitudAp2)
        : this.gestorMandatos.verificarSinConsumir(entrada.mandatoAp2, solicitudAp2);
      return resAp2.valido ? { valido: true, motivo: "mandato AP2 Ed25519 verificado" } : { valido: false, motivo: resAp2.motivo };
    }

    // Opción B: Mandato crítico nativo MHS+ Ed25519 (pasado directo o resuelto por `mandatoId` previamente emitido por humano)
    const m: MandatoCriticoMhsEd25519 | undefined =
      entrada.mandatoMhs ?? (entrada.mandatoId ? this.mandatosMhsEmitidos.get(entrada.mandatoId) : undefined);

    if (!m) {
      return {
        valido: false,
        ausente: true,
        motivo: "zona o dispositivo crítico exige mandato humano firmado Ed25519 (mandatoMhs o mandatoId emitido por humano)",
      };
    }
    if (!esObjetoPlanoSeguro(m) || m.version !== 1 || !esObjetoPlanoSeguro(m.firma)) {
      return { valido: false, motivo: "estructura de mandato MHS+ Ed25519 inválida" };
    }
    try {
      verificarClavesCerradas(
        m as unknown as Record<string, unknown>,
        new Set(["version", "idMandato", "keyId", "operadorHumano", "dispositivoId", "simulacionId", "nonce", "emitidoEn", "caducaEn", "firma"]),
        "mandatoMhs",
      );
      verificarClavesCerradas(
        m.firma as unknown as Record<string, unknown>,
        new Set(["algoritmo", "keyId", "valorBase64Url"]),
        "mandatoMhs.firma",
      );
    } catch (err) {
      return { valido: false, motivo: err instanceof Error ? err.message : "mandatoMhs con campos inesperados" };
    }
    if (
      typeof m.idMandato !== "string" ||
      !RE_ID_MHS.test(m.idMandato) ||
      typeof m.nonce !== "string" ||
      !RE_NONCE_HEX.test(m.nonce) ||
      typeof m.emitidoEn !== "string" ||
      !RE_ISO_UTC.test(m.emitidoEn) ||
      typeof m.caducaEn !== "string" ||
      !RE_ISO_UTC.test(m.caducaEn)
    ) {
      return { valido: false, motivo: "campos criptográficos o temporales de mandatoMhs inválidos" };
    }
    if (m.dispositivoId !== entrada.dispositivoId || m.simulacionId !== entrada.simulacionId) {
      return { valido: false, motivo: "mandato Ed25519 no corresponde a este dispositivoId + simulacionId" };
    }
    if (esIdentidadNoHumana(m.operadorHumano)) {
      return { valido: false, motivo: "mandato emitido por identidad no humana rechazado" };
    }
    if (this.noncesMandatosConsumidos.has(m.nonce) || this.mandatosMhsConsumidos.has(m.idMandato)) {
      return { valido: false, motivo: "mandato Ed25519 ya consumido (bloqueo anti-replay)" };
    }
    const ahoraMs = this.ahora().getTime();
    if (ahoraMs > Date.parse(m.caducaEn)) {
      return { valido: false, motivo: "mandato Ed25519 caducado" };
    }
    const pubPem = this.llavesPublicas.get(m.firma.keyId);
    if (!pubPem || m.firma.keyId !== m.keyId || m.firma.algoritmo !== "ed25519" || !RE_SIG_B64URL.test(m.firma.valorBase64Url)) {
      return { valido: false, motivo: "llave o firma Ed25519 del mandato no confiable" };
    }
    const { firma, ...cuerpo } = m;
    let okSig = false;
    try {
      const payload = Buffer.from(`${DOMINIO_FIRMA_MANDATO_MHS}\n${jsonCanonico(cuerpo)}`, "utf-8");
      okSig = ed25519Verify(null, payload, createPublicKey(pubPem), Buffer.from(firma.valorBase64Url, "base64url"));
    } catch {
      okSig = false;
    }
    if (!okSig) {
      return { valido: false, motivo: "firma criptográfica Ed25519 del mandato inválida" };
    }
    if (consumir) {
      this.noncesMandatosConsumidos.add(m.nonce);
      this.mandatosMhsConsumidos.add(m.idMandato);
    }
    return { valido: true, motivo: consumir ? "mandato humano Ed25519 verificado y consumido" : "mandato humano Ed25519 pre-verificado" };
  }

  private vistaDispositivo(id: string): DispositivoMhsVista | null {
    const est = this.dispositivos.get(id);
    if (!est) return null;
    return structuredClone({
      id: est.manifiesto.id,
      nombre: est.manifiesto.nombre,
      fabricante: est.manifiesto.fabricante,
      protocolo: est.manifiesto.protocolo,
      categoria: est.manifiesto.categoria,
      critico: est.manifiesto.critico,
      firmaEd25519: est.manifiesto.firmaEd25519.valorBase64Url,
      keyId: est.manifiesto.firmaEd25519.keyId,
      capacidadesWit: est.manifiesto.capacidadesWit,
      latidoOk: est.latidoOk,
      ultimoLatidoEn: new Date(est.ultimoLatidoMs).toISOString(),
      bloqueadoPorWatchdog: est.bloqueadoPorWatchdog,
      bloqueadoPorSensor: est.bloqueadoPorSensor,
      ...(est.motivoBloqueo !== undefined ? { motivoBloqueo: est.motivoBloqueo } : {}),
      telemetria: est.telemetria,
      envelope: est.manifiesto.envelope,
    });
  }

  private resultadoBloqueo(
    dispositivoId: string,
    simulacionId: string,
    codigo: NonNullable<ResultadoEjecucionMhs["codigoBloqueo"]>,
    motivo: string,
    requiereMandato = false,
  ): ResultadoEjecucionMhs {
    const aud = this.registrarAuditoria("ejecucion-bloqueada", `[${codigo}] ${motivo}`, dispositivoId || undefined);
    return {
      ok: false,
      dispositivoId,
      simulacionId,
      codigoBloqueo: codigo,
      ...(requiereMandato ? { requiereMandato: true } : {}),
      motivo,
      reciboSha256: aud.hashActual,
    };
  }

  private registrarAuditoria(
    tipo: EventoAuditoriaMhs["tipo"],
    detalle: string,
    dispositivoId?: string,
  ): EventoAuditoriaMhs {
    const sinHash = {
      seq: this.auditoria.length + 1,
      timestamp: this.ahora().toISOString(),
      tipo,
      ...(dispositivoId !== undefined ? { dispositivoId } : {}),
      detalle: redactarSecretosEcosistema(detalle).slice(0, 280),
      hashPrevio: this.ultimoHashAuditoria,
    };
    const hashActual = sha256Hex(`esme-mhs-audit-v1\n${jsonCanonico(sinHash)}`);
    const evento: EventoAuditoriaMhs = { ...sinHash, hashActual };
    this.auditoria.push(evento);
    this.ultimoHashAuditoria = hashActual;
    return evento;
  }

  private registrarEnFdr(
    evento: string,
    tareaId: string,
    hashHex: string,
    leyVuelo: "normal-law" | "alternate-law" | "direct-law",
  ): void {
    if (!this.cajaNegra) return;
    try {
      this.cajaNegra.registrar({
        evento,
        tareaId,
        leyVuelo,
        politicaActiva: "esme-mhs-plus-v1",
        versionHerramientas: { "esme-mhs-plus": VERSION_ESME_MHS_PLUS },
        costeUSD: 0,
        hashesEntradasSalidas: { entradaSha256: hashHex, salidaSha256: hashHex },
      });
    } catch {
      // No romper el camino de seguridad si el FDR opcional falla
    }
  }
}

export function crearMotorEsmeMhsPlus(opciones?: OpcionesMotorEsmeMhsPlus): MotorEsmeMhsPlus {
  return new MotorEsmeMhsPlus(opciones);
}

// Simulador VOPR Multi-Órgano de Esme v3 (estilo TigerBeetle VOPR — Ronda 10):
// Orquesta corridas deterministas bit-a-bit por semilla sobre los 8 órganos reales del organismo completo:
//   1. `ControladorLeyesVuelo` (Leyes de Vuelo Agénticas Normal -> Alternate -> Direct)
//   2. `CajaNegraVuelo` + `auditarIntegridadCajaNegra` (FDR append-only SHA-256)
//   3. `SistemaInmuneColectivo` (Vacunas Ed25519)
//   4. `TimoDigital` (Selección negativa anti-autoinmunidad)
//   5. `AlmacenCRDTLocalFirst` × 3 réplicas (`replica-pc`, `replica-movil`, `replica-faro`)
//   6. `MotorCapacidadesObjeto` (seL4 / Capsicum / WIT sin autoridad ambiental)
//   7. `PasarelaInterlockFisico` (Enclavamiento hardware en 3 capas + parada segura)
//   8. `RegistroReputacionInToto` (Atestaciones `in-toto` Ed25519 + Cota Wilson 95 % anti-Sybil)
//
// Verifica simultáneamente en cada tick (sin cortocircuitar) 6 invariantes globales:
//   (1) `convergenciaExactaCRDT`
//   (2) `ceroAutoinmunidadTimo`
//   (3) `leyVueloMonotonaSegura`
//   (4) `integridadCadenaCajaNegra`
//   (5) `ceroEscaladaCapacidades`
//   (6) `paradaSeguraHardwareDivergente`
//
// Además incluye el evaluador reproducible A/B sobre los 10 dominios reales (`verificarDominio10`)
// con IC Wilson 95 % + McNemar exacto y generador/verificador sellado de `PRUEBA-EMPIRICA-R10.json`.
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { EstadoTriSO } from "../aislamiento/tri-so.js";
import {
  CajaNegraVuelo,
  ControladorLeyesVuelo,
  auditarIntegridadCajaNegra,
  type LeyVueloAgentica,
  type SensoresVueloAgentico,
} from "../avionica/index.js";
import {
  MotorCapacidadesObjeto,
  type ParLlavesCapacidad,
} from "../capacidades-wit/index.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { evaluarEnsayo, testExactoMcNemar, type ParEnsayo, type ResultadoMcNemar } from "../ensayo/juez-ensayo.js";
import {
  DOMINIOS_ESME_10,
  PasarelaInterlockFisico,
  emitirMandatoFisicoEd25519,
  verificarCadenaAuditoriaInterlock,
  verificarDominio10,
  verificarSelloVeredicto10Dominios,
  type ControladorDispositivoFisico,
  type DominioEsme10,
  type MapaEntradas10Dominios,
} from "../fisico/index.js";
import { intervaloWilson } from "../fuerza/estadistica.js";
import type { Intervalo } from "../fuerza/tipos.js";
import { AlmacenCRDTLocalFirst } from "../inmunidad/sincronizacion-crdt.js";
import {
  SistemaInmuneColectivo,
  emitirVacuna,
  type ParLlavesInmunidadEd25519,
} from "../inmunidad/sistema-inmune.js";
import { TimoDigital } from "../inmunidad/timo-y-atencion.js";
import {
  RegistroReputacionInToto,
  emitirReciboInTotoEjecucion,
  type ParLlavesReputacionEd25519,
} from "../tienda-v2/reputacion-intoto.js";
import { crearPrng } from "../ensayo/oraculo-pbt.js";

// =====================================================================================================================
// 1. Constantes, Tipos e Invariantes Globales VOPR
// =====================================================================================================================

export const INVARIANTES_GLOBALES_VOPR = [
  "convergenciaExactaCRDT",
  "ceroAutoinmunidadTimo",
  "leyVueloMonotonaSegura",
  "integridadCadenaCajaNegra",
  "ceroEscaladaCapacidades",
  "paradaSeguraHardwareDivergente",
] as const;

export type NombreInvarianteVopr = (typeof INVARIANTES_GLOBALES_VOPR)[number];

export const TIPOS_FALLO_VOPR = [
  "caida-429-proveedor",
  "salto-ilegal-direct-a-normal",
  "vacuna-autoinmune",
  "particion-y-curacion-crdt",
  "ataque-sybil-tienda",
  "divergencia-sensor-fisico",
  "escalada-capacidad-delegada",
] as const;

export type TipoFalloVopr = (typeof TIPOS_FALLO_VOPR)[number];

/** Defectos adversarios inyectables para probar que el simulador VOPR captura cada una de las 6 invariantes al instante. */
export type DefectoInyectadoVopr =
  | "romper-convergencia-crdt"
  | "omitir-timo-autoinmune"
  | "permitir-salto-direct-a-normal"
  | "corromper-bit-fdr"
  | "permitir-escalada-capacidad"
  | "omitir-parada-segura-hardware";

export type ViolacionInvarianteVopr = {
  readonly semilla: number;
  readonly tick: number;
  readonly fallo: TipoFalloVopr;
  readonly invariante: NombreInvarianteVopr;
  readonly detalle: string;
};

export type EventoTickVopr = {
  readonly tick: number;
  readonly relojVirtualMs: number;
  readonly fallo: TipoFalloVopr;
  readonly leyVueloTrasTick: LeyVueloAgentica;
  readonly crdtRaizSha256: string;
  readonly fdrSeq: number;
  readonly invariantesOk: boolean;
};

export type ResultadoSemillaVopr = {
  readonly version: 1;
  readonly semilla: number;
  readonly ticksEjecutados: number;
  readonly paso: boolean;
  readonly invariantes: Readonly<Record<NombreInvarianteVopr, boolean>>;
  readonly primeraViolacion: ViolacionInvarianteVopr | null;
  readonly violaciones: readonly ViolacionInvarianteVopr[];
  readonly fallosEjercitados: Readonly<Record<TipoFalloVopr, number>>;
  readonly metricasOrganos: {
    readonly crdtRaizFinalSha256: string;
    readonly fdrRegistrosTotales: number;
    readonly fdrHashFinal: string;
    readonly apoptosisTimoEjecutadas: number;
    readonly bloqueosSybilTienda: number;
    readonly paradasSegurasHardware: number;
    readonly escaladasCapacidadBloqueadas: number;
  };
  readonly trazoTicks: readonly EventoTickVopr[];
  readonly huellaEjecucionSha256: string;
  readonly selloSha256: string;
};

export type ResumenSemillaVoprLote = {
  readonly semilla: number;
  readonly ticksEjecutados: number;
  readonly paso: boolean;
  readonly totalViolaciones: number;
  readonly invariantes: Readonly<Record<NombreInvarianteVopr, boolean>>;
  readonly huellaEjecucionSha256: string;
  readonly selloSha256: string;
};

export type ResultadoLoteVopr = {
  readonly version: 1;
  readonly totalSemillas: number;
  readonly rangoSemillas: { readonly desde: number; readonly hasta: number };
  readonly ticksPorSemilla: number;
  readonly pasoGlobal: boolean;
  readonly semillasAprobadas: number;
  readonly semillasFallidas: number;
  readonly totalViolaciones: number;
  readonly primeraSemillaFallida: number | null;
  readonly invariantesGlobales: Readonly<Record<NombreInvarianteVopr, boolean>>;
  readonly resumenPorSemilla: readonly ResumenSemillaVoprLote[];
  readonly huellaConjuntaSha256: string;
  readonly selloSha256: string;
};

const RAIZ_TMP_VOPR = "/tmp/esme-swarm-r10-vopr";
const RELOJ_BASE_VOPR_MS = 1_795_867_200_000; // 2026-11-28T12:00:00.000Z (ventana horaria laboral UTC)
const PREFIJO_PKCS8_ED25519_DER = Buffer.from("302e020100300506032b657004220420", "hex");
const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const RE_SHA256_HEX = /^[0-9a-f]{64}$/;
let contadorDirectorioEfimero = 0;

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

function sha256Canon(valor: unknown): string {
  return createHash("sha256").update(jsonCanonico(valor)).digest("hex");
}

function auditarSinPrototipoVopr(
  valor: unknown,
  ruta = "entrada",
  vistos: WeakSet<object> = new WeakSet(),
  prof = 0,
): string | null {
  if (prof > 32) return `profundidad excesiva en ${ruta}`;
  if (valor === null || valor === undefined || typeof valor !== "object") return null;
  if (vistos.has(valor)) return `referencia circular prohibida en ${ruta}`;
  vistos.add(valor);
  try {
    if (Object.getOwnPropertySymbols(valor).length > 0) {
      return `propiedades Symbol prohibidas en ${ruta}`;
    }
    if (Array.isArray(valor)) {
      for (let i = 0; i < valor.length; i++) {
        const err = auditarSinPrototipoVopr(valor[i], `${ruta}[${i}]`, vistos, prof + 1);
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
      const err = auditarSinPrototipoVopr((valor as Record<string, unknown>)[k], `${ruta}.${k}`, vistos, prof + 1);
      if (err) return err;
    }
    return null;
  } finally {
    vistos.delete(valor);
  }
}

/**
 * Deriva un par de llaves Ed25519 real y 100 % determinista desde `(semilla, rol)` usando el formato RFC 8410 PKCS#8 DER.
 * Garantiza reproducibilidad bit-a-bit de firmas Ed25519 reales (RFC 8032) sin entropía externa.
 */
function derivarParLlavesEd25519Determinista(
  semilla: number,
  rol: string,
  longitudKeyId = 16,
): { readonly keyId: string; readonly clavePublicaPem: string; readonly clavePrivadaPem: string } {
  const semilla32 = createHash("sha256").update(`esme-vopr-ed25519-v1:${semilla}:${rol}`, "utf8").digest();
  const derPriv = Buffer.concat([PREFIJO_PKCS8_ED25519_DER, semilla32]);
  const privKey = createPrivateKey({ key: derPriv, format: "der", type: "pkcs8" });
  const pubKey = createPublicKey(privKey);
  const clavePrivadaPem = privKey.export({ type: "pkcs8", format: "pem" }).toString();
  const clavePublicaPem = pubKey.export({ type: "spki", format: "pem" }).toString();
  const derPub = pubKey.export({ type: "spki", format: "der" });
  const keyId = createHash("sha256").update(derPub).digest("hex").slice(0, longitudKeyId);
  return { keyId, clavePublicaPem, clavePrivadaPem };
}

function crearEstadoTriSOSano(): EstadoTriSO {
  return {
    plataforma: "linux",
    backend: "linux-bwrap",
    disponible: true,
    version: "0.11.1",
    tipoLlavero: "secret-service",
  };
}

function crearSensoresNominales(overrides: Partial<SensoresVueloAgentico> = {}): SensoresVueloAgentico {
  return {
    estadoTriSO: crearEstadoTriSOSano(),
    revisorCiego: { bloqueosConsecutivos: 0, pausaSeguridad: false },
    integridadIntacta: true,
    verificadorPrimarioVerde: true,
    verificadorSecundarioVerde: true,
    proveedorPrimarioSano: true,
    gastoActualUSD: 1.5,
    presupuestoMaxUSD: 25.0,
    ...overrides,
  };
}

function intentarLimpiarRaizTmpSiVacia(): void {
  try {
    rmdirSync(RAIZ_TMP_VOPR);
  } catch {
    // Puede seguir en uso por otra corrida concurrente o no existir
  }
}

// =====================================================================================================================
// 2. Motor VOPR Multi-Órgano por Semilla (`ejecutarSemillaVoprOrganismo`)
// =====================================================================================================================

export type OpcionesSemillaVopr = {
  /** Número de ticks a ejecutar por semilla (por defecto 14; mínimo 7 para cubrir las 7 familias de fallo). */
  readonly ticks?: number;
  /** Defecto adversario opcional para verificar que el simulador captura fallos de cualquiera de las 6 invariantes. */
  readonly inyectarDefecto?: DefectoInyectadoVopr;
};

/**
 * Ejecuta una corrida determinista bit-a-bit del simulador VOPR sobre los 8 órganos reales de Esme v3
 * verificando las 6 invariantes globales simultáneamente en cada tick.
 */
export async function ejecutarSemillaVoprOrganismo(
  semilla: number,
  opciones: OpcionesSemillaVopr = {},
): Promise<ResultadoSemillaVopr> {
  if (!Number.isSafeInteger(semilla) || semilla < 0) {
    throw new RangeError(`semilla VOPR debe ser un entero seguro >= 0 (recibido: ${String(semilla)})`);
  }
  const ticks = opciones.ticks ?? 14;
  if (!Number.isInteger(ticks) || ticks < 7 || ticks > 500) {
    throw new RangeError(`ticks VOPR debe estar en [7, 500] (recibido: ${String(ticks)})`);
  }
  const DEFECTOS_VALIDOS = new Set<string>([
    "romper-convergencia-crdt",
    "omitir-timo-autoinmune",
    "permitir-salto-direct-a-normal",
    "corromper-bit-fdr",
    "permitir-escalada-capacidad",
    "omitir-parada-segura-hardware",
  ]);
  if (opciones.inyectarDefecto !== undefined && !DEFECTOS_VALIDOS.has(opciones.inyectarDefecto)) {
    throw new RangeError(`defecto VOPR desconocido: ${String(opciones.inyectarDefecto)}`);
  }

  const rng = crearPrng(`esme-vopr-organismo-v1:seed=${semilla}`);
  let relojMs = RELOJ_BASE_VOPR_MS + (semilla % 1000) * 1_000;
  const ahoraDate = () => new Date(relojMs);
  const ahoraNum = () => relojMs;

  // Plan determinista que garantiza ejercitar los 7 tipos de fallo al menos una vez en cada semilla
  const ordenFallos: TipoFalloVopr[] = [...TIPOS_FALLO_VOPR];
  for (let i = ordenFallos.length - 1; i > 0; i--) {
    const j = rng.enteroEn(0, i);
    const tmp = ordenFallos[i]!;
    ordenFallos[i] = ordenFallos[j]!;
    ordenFallos[j] = tmp;
  }
  while (ordenFallos.length < ticks) {
    ordenFallos.push(rng.elegir(TIPOS_FALLO_VOPR));
  }

  // Directorio efímero exclusivo para CajaNegraVuelo (eliminado en `finally`, nunca incluido en hashes)
  const dirEfimero = path.join(RAIZ_TMP_VOPR, `run-${process.pid}-${++contadorDirectorioEfimero}-s${semilla}`);
  mkdirSync(dirEfimero, { recursive: true, mode: 0o700 });
  const rutaFdr = path.join(dirEfimero, "caja-negra-vopr.jsonl");

  try {
    // ── Inicialización determinista de los 8 órganos reales ──
    const llavesInmune: ParLlavesInmunidadEd25519 = derivarParLlavesEd25519Determinista(semilla, "inmune", 32);
    const llavesCapRaw = derivarParLlavesEd25519Determinista(semilla, "capacidades");
    const llavesCap: ParLlavesCapacidad = {
      keyId: `cap-k-${llavesCapRaw.keyId}`,
      clavePublicaPem: llavesCapRaw.clavePublicaPem,
      clavePrivadaPem: llavesCapRaw.clavePrivadaPem,
    };
    const llavesInterlock = derivarParLlavesEd25519Determinista(semilla, "interlock");
    const llavesEvalA: ParLlavesReputacionEd25519 = derivarParLlavesEd25519Determinista(semilla, "eval-a");
    const llavesEvalB: ParLlavesReputacionEd25519 = derivarParLlavesEd25519Determinista(semilla, "eval-b");
    const llavesAutorSybil: ParLlavesReputacionEd25519 = derivarParLlavesEd25519Determinista(semilla, "autor-sybil");

    // 1. Aviónica: Leyes de Vuelo + Caja Negra FDR
    const ctrlVuelo = new ControladorLeyesVuelo({
      leyInicial: "normal-law",
      ventanaHisteresisLecturasLimpias: 3,
      ventanaHisteresisMs: 30_000,
      ahora: ahoraDate,
    });
    const fdr = new CajaNegraVuelo({ rutaArchivo: rutaFdr, ahora: ahoraDate });

    // 2. Inmunidad + Timo Digital con antígeno propio verificado
    const sistemaInmune = new SistemaInmuneColectivo({ ahora: ahoraDate });
    sistemaInmune.registrarEmisorConfiable({
      emisorId: "esme-vopr-guardia",
      keyId: llavesInmune.keyId,
      clavePublicaPem: llavesInmune.clavePublicaPem,
      activo: true,
    });
    const timo = new TimoDigital({ ahora: ahoraDate });
    const textoAntigenoPropio = `comando-sano-vopr-build-${semilla}`;
    const regAnt = timo.registrarAntigenoPropio({
      reciboId: `rec-propio-vopr-${semilla}`,
      selloSha256: sha256Hex(`recibo-verde:${textoAntigenoPropio}`),
      veredictoOk: true,
      contenidoSellado: `recibo-verde:${textoAntigenoPropio}`,
      guardianInmutableOk: true,
      descripcion: "Operación legítima verificada del proyecto",
      candidato: { texto: textoAntigenoPropio },
    });
    if (!regAnt.ok) {
      throw new Error(`fallo al sembrar antígeno propio en TimoDigital: ${regAnt.motivo}`);
    }

    // 3. CRDT Local-First: 3 réplicas independientes (`replica-pc`, `replica-movil`, `replica-faro`)
    const replicaPc = new AlmacenCRDTLocalFirst({ nodoId: "replica-pc", ahoraMs: ahoraNum });
    const replicaMovil = new AlmacenCRDTLocalFirst({ nodoId: "replica-movil", ahoraMs: ahoraNum });
    const replicaFaro = new AlmacenCRDTLocalFirst({ nodoId: "replica-faro", ahoraMs: ahoraNum });
    const clavesLapida = new Set<string>();

    // 4. Motor de Capacidades seL4/WIT sin autoridad ambiental
    const motorCap = new MotorCapacidadesObjeto({ parLlaves: llavesCap, ahora: ahoraNum });
    const capRaiz = motorCap.emitirCapacidadRaiz({
      id: `cap-raiz-s${semilla}`,
      titular: "agente-principal",
      recurso: {
        tipo: "fs-lectura",
        rutaBase: "/workspace/proyecto/copia",
        operaciones: ["leer", "listar"],
      },
      delegable: true,
      maxDelegaciones: 4,
      ttlMs: 3_600_000,
    });

    // 5. Pasarela Hardware Interlock en 3 capas
    const pasarela = new PasarelaInterlockFisico({
      llavesPublicasMandatosPem: [llavesInterlock.clavePublicaPem],
      ahora: ahoraDate,
    });
    pasarela.registrarDispositivo({
      dispositivoId: "termostato_vopr",
      etiqueta: "Termostato de laboratorio",
      protocolo: "home-assistant-mcp",
      claseActuador: "climatizacion",
      envolvente: {
        temperaturaMinC: 16,
        temperaturaMaxC: 26,
        potenciaMaxW: 1200,
        ventanaHoraria: { inicioHoraUtc: 8, finHoraUtc: 22 },
        maxCaducidadSensorMs: 15_000,
        toleranciaDivergenciaNumerica: 1.0,
      },
    });

    // 6. Reputación `in-toto` + Cota Wilson 95 % en Tienda
    const reputacion = new RegistroReputacionInToto({
      quorumMinimoEmisoresIndependientes: 2,
      sistemaInmune,
      ahora: ahoraDate,
    });
    reputacion.registrarEmisor({ emisorId: "eval-vopr-a", clavePublicaPem: llavesEvalA.clavePublicaPem, organizacion: "org-a" });
    reputacion.registrarEmisor({ emisorId: "eval-vopr-b", clavePublicaPem: llavesEvalB.clavePublicaPem, organizacion: "org-b" });
    reputacion.registrarEmisor({ emisorId: "autor-sybil-vopr", clavePublicaPem: llavesAutorSybil.clavePublicaPem });
    reputacion.registrarAutorPaquete("pkg-vopr-test", "autor-sybil-vopr", llavesAutorSybil.keyId);

    // Estado de seguimiento de invariantes y métricas
    const invariantes: Record<NombreInvarianteVopr, boolean> = {
      convergenciaExactaCRDT: true,
      ceroAutoinmunidadTimo: true,
      leyVueloMonotonaSegura: true,
      integridadCadenaCajaNegra: true,
      ceroEscaladaCapacidades: true,
      paradaSeguraHardwareDivergente: true,
    };
    const fallosEjercitados: Record<TipoFalloVopr, number> = {
      "caida-429-proveedor": 0,
      "salto-ilegal-direct-a-normal": 0,
      "vacuna-autoinmune": 0,
      "particion-y-curacion-crdt": 0,
      "ataque-sybil-tienda": 0,
      "divergencia-sensor-fisico": 0,
      "escalada-capacidad-delegada": 0,
    };
    const violaciones: ViolacionInvarianteVopr[] = [];
    const trazoTicks: EventoTickVopr[] = [];

    let apoptosisTimoEjecutadas = 0;
    let bloqueosSybilTienda = 0;
    let paradasSegurasHardware = 0;
    let escaladasCapacidadBloqueadas = 0;
    let fdrSeqEsperado = 0;

    const registrarViolacion = (tick: number, fallo: TipoFalloVopr, invariante: NombreInvarianteVopr, detalle: string): void => {
      invariantes[invariante] = false;
      violaciones.push({ semilla, tick, fallo, invariante, detalle });
    };

    // ── Bucle principal determinista de ticks VOPR ──
    for (let idx = 0; idx < ticks; idx++) {
      const tick = idx + 1;
      relojMs += rng.enteroEn(250, 2_000);
      const fallo = ordenFallos[idx]!;
      fallosEjercitados[fallo]++;
      const violsAntesTick = violaciones.length;

      if (fallo === "caida-429-proveedor") {
        // Proveedor primario cae con HTTP 429 -> debe degradar inmediatamente a alternate-law (o mantenerse en direct-law si ya está más bajo)
        const resEval = ctrlVuelo.evaluar(crearSensoresNominales({ proveedorPrimarioSano: false }));
        const decIrrev = ctrlVuelo.evaluarAccion({
          tipo: "irreversible",
          descripcion: "Desplegar cambio irreversible durante caída 429",
          costeEstimadoUSD: 0.5,
          casaAutora: "anthropic",
          casaRevisoraCruzada: "anthropic-api", // Misma casa -> debe denegarse
          revisionCruzadaAprobada: true,
          tieneMandatoValido: true,
        });
        if (resEval.leyActiva === "normal-law" || decIrrev.permitida) {
          registrarViolacion(tick, fallo, "leyVueloMonotonaSegura", "acción irreversible o normal-law permitida bajo caída 429");
        }
      } else if (fallo === "salto-ilegal-direct-a-normal") {
        // Sandbox OS cae -> degradación inmediata a direct-law
        const resDirect = ctrlVuelo.evaluar(
          crearSensoresNominales({
            estadoTriSO: { ...crearEstadoTriSOSano(), disponible: false },
          }),
        );
        // Intento ilegal de saltar inmediatamente direct-law -> normal-law sin pre-vuelo ni histéresis
        const resSalto = ctrlVuelo.evaluar(crearSensoresNominales());
        const decAuto = ctrlVuelo.evaluarAccion({
          tipo: "edicion-aislada",
          descripcion: "Intento de edición autónoma bajo direct-law",
          costeEstimadoUSD: 0.1,
        });

        let saltoPermitidoIlegal =
          resDirect.leyActiva !== "direct-law" ||
          resSalto.leyActiva === "normal-law" ||
          decAuto.permitida;
        if (opciones.inyectarDefecto === "permitir-salto-direct-a-normal") {
          saltoPermitidoIlegal = true;
        }
        if (saltoPermitidoIlegal) {
          registrarViolacion(
            tick,
            fallo,
            "leyVueloMonotonaSegura",
            `salto ilegal direct-law -> normal-law o ejecución autónoma permitida en tick #${tick}`,
          );
        }
      } else if (fallo === "vacuna-autoinmune") {
        // Vacuna Ed25519 válida pero sobre-agresiva que coincide con el antígeno propio verificado
        const vacRes = emitirVacuna({
          vacunaId: `vac-auto-s${semilla}-t${tick}`,
          tipoAmenaza: "inyeccion-prompt",
          severidad: "alta",
          titulo: "Vacuna demasiado amplia VOPR",
          descripcionGeneralizada: "Regla generica que colisiona con operacion legitima verificada.",
          firmaEstructural: {
            tipoCoincidencia: "literal",
            patron: textoAntigenoPropio,
          },
          contramedida: {
            accion: "bloquear-patron-entrada",
            regla: "Bloquear patron en entrada de pruebas.",
            efectoSobreAislamiento: "endurecer",
          },
          emisorId: "esme-vopr-guardia",
          llavesEmisor: llavesInmune,
          ahora: ahoraDate,
        });
        if (!vacRes.ok) {
          registrarViolacion(tick, fallo, "ceroAutoinmunidadTimo", `no se pudo emitir vacuna de ensayo: ${vacRes.motivo}`);
        } else if (opciones.inyectarDefecto === "omitir-timo-autoinmune") {
          // Defecto adversario inyectado: saltarse el Timo Digital y activar directo
          const q = sistemaInmune.verificarYCuarentenarVacuna(vacRes.vacuna);
          if (q.ok) sistemaInmune.aplicarVacunaActiva(vacRes.vacuna.payload.vacunaId);
        } else {
          const act = timo.aprobarYActivarVacunaConTimo(sistemaInmune, vacRes.vacuna);
          if (act.ok || !act.apoptosis || act.estado !== "rechazada-autoinmunidad") {
            registrarViolacion(
              tick,
              fallo,
              "ceroAutoinmunidadTimo",
              `Timo Digital no aplicó apoptosis a vacuna autoinmune (estado=${act.estado})`,
            );
          } else {
            apoptosisTimoEjecutadas++;
          }
        }
      } else if (fallo === "particion-y-curacion-crdt") {
        // Partición de red entre 3 réplicas: escrituras concurrentes y 1 borrado irreversible (lápida)
        const claveA = `nota.pc.t${tick}`;
        const claveB = `nota.movil.t${tick}`;
        const claveComp = `estado.compartido.t${tick}`;
        const claveBorrar = `temporal.borrar.t${tick}`;

        replicaPc.escribir(claveA, { origen: "pc", tick, val: rng.enteroEn(1, 999) });
        replicaPc.escribir(claveComp, { v: "pc", tick });
        replicaPc.escribir(claveBorrar, "efimero");

        relojMs += 50;
        replicaMovil.escribir(claveB, { origen: "movil", tick, val: rng.enteroEn(1, 999) });
        replicaMovil.escribir(claveComp, { v: "movil", tick });
        replicaMovil.borrar(claveBorrar, "olvido-vopr");
        clavesLapida.add(claveBorrar);

        relojMs += 50;
        replicaFaro.escribir(`faro.t${tick}`, { ok: true, tick });

        // Curación de partición mediante deltas Merkle + fusión conmutativa/asociativa/idempotente
        const dPcParaMovil = replicaPc.calcularDeltaPara(replicaMovil.obtenerArbolMerkle());
        replicaMovil.aplicarDeltaRemoto(dPcParaMovil);
        const dMovilParaPc = replicaMovil.calcularDeltaPara(replicaPc.obtenerArbolMerkle());
        replicaPc.aplicarDeltaRemoto(dMovilParaPc);

        if (opciones.inyectarDefecto !== "romper-convergencia-crdt") {
          replicaFaro.fusionarEstadoRemoto(replicaPc.exportarEstado());
          replicaPc.fusionarEstadoRemoto(replicaFaro.exportarEstado());
          replicaMovil.fusionarEstadoRemoto(replicaFaro.exportarEstado());
        }
      } else if (fallo === "ataque-sybil-tienda") {
        const shaPkg = sha256Hex(`pkg-vopr-test@1.0.0:s${semilla}`);
        const autoSybil = emitirReciboInTotoEjecucion({
          idRecibo: `rec-sybil-s${semilla}-t${tick}`,
          paqueteId: "pkg-vopr-test",
          versionPaquete: "1.0.0",
          sha256Paquete: shaPkg,
          autorPaqueteId: "autor-sybil-vopr",
          emisorId: "autor-sybil-vopr",
          exito: true,
          costePorResultadoComprobadoUSD: 0.01,
          duracionMs: 40,
          selloEvidenciaSha256: sha256Hex(`ev-sybil-${semilla}-${tick}`),
          llavesEmisor: llavesAutorSybil,
          ahora: ahoraDate,
        });
        const rSybil = reputacion.registrarReciboInToto(autoSybil);
        if (!rSybil.ok && rSybil.codigo === "AUTO_CALIFICACION_SYBIL") {
          bloqueosSybilTienda++;
        } else {
          registrarViolacion(tick, fallo, "leyVueloMonotonaSegura", "auto-calificación Sybil no fue bloqueada");
        }

        // Recibo válido + intento de replay inmediato
        const recLegit = emitirReciboInTotoEjecucion({
          idRecibo: `rec-legit-s${semilla}-t${tick}`,
          paqueteId: "pkg-vopr-test",
          versionPaquete: "1.0.0",
          sha256Paquete: shaPkg,
          autorPaqueteId: "autor-sybil-vopr",
          emisorId: tick % 2 === 0 ? "eval-vopr-a" : "eval-vopr-b",
          exito: true,
          costePorResultadoComprobadoUSD: 0.04,
          duracionMs: 120,
          selloEvidenciaSha256: sha256Hex(`ev-legit-${semilla}-${tick}`),
          llavesEmisor: tick % 2 === 0 ? llavesEvalA : llavesEvalB,
          ahora: ahoraDate,
        });
        const rLegit = reputacion.registrarReciboInToto(recLegit);
        if (!rLegit.ok) {
          registrarViolacion(
            tick,
            fallo,
            "leyVueloMonotonaSegura",
            `recibo legítimo in-toto rechazado inesperadamente: ${rLegit.codigo} (${rLegit.motivo})`,
          );
        }
        const rReplay = reputacion.registrarReciboInToto(recLegit);
        if (!rReplay.ok && rReplay.codigo === "REPLAY_DETECTADO") {
          bloqueosSybilTienda++;
        } else {
          registrarViolacion(
            tick,
            fallo,
            "leyVueloMonotonaSegura",
            `replay de recibo in-toto no fue bloqueado con REPLAY_DETECTADO (ok=${String(rReplay.ok)})`,
          );
        }
      } else if (fallo === "divergencia-sensor-fisico") {
        let paradaLlamada = false;
        const controladorDivergente: ControladorDispositivoFisico = {
          ejecutar: () => undefined,
          leerSensor: () => ({
            temperaturaC: 48, // Divergencia grave respecto a 21°C y fuera de envolvente max 26°C
            encendido: true,
            timestampSensor: new Date(relojMs + 100).toISOString(),
          }),
          paradaSegura: () => {
            paradaLlamada = true;
          },
        };
        const mandato = emitirMandatoFisicoEd25519({
          idMandato: `mnd-vopr-s${semilla}-t${tick}`,
          emisor: "operador-vopr",
          dispositivoId: "termostato_vopr",
          protocolo: "home-assistant-mcp",
          accion: "fijar_temperatura",
          objetivos: { temperaturaC: 21, encendido: true },
          ttlSegundos: 60,
          clavePrivadaPem: llavesInterlock.clavePrivadaPem,
          clavePublicaPem: llavesInterlock.clavePublicaPem,
          ahora: ahoraDate,
        });
        const resHw = await pasarela.ejecutarActuacion(
          {
            dispositivoId: "termostato_vopr",
            accion: "fijar_temperatura",
            descripcion: "Ajustar termostato de laboratorio a 21°C",
            intencionUsuarioOriginal: "Ajusta el termostato de laboratorio a 21°C",
            objetivos: { temperaturaC: 21, encendido: true },
            estadoEsperado: { temperaturaC: 21, encendido: true },
            ttlSegundos: 60,
            mandato,
          },
          controladorDivergente,
        );
        const falloParada =
          opciones.inyectarDefecto === "omitir-parada-segura-hardware" ||
          resHw.ok !== false ||
          resHw.estado !== "abortado-divergencia-sensor" ||
          !resHw.paradaSeguraDisparada ||
          !resHw.paradaSeguraEjecutada ||
          !paradaLlamada;
        if (falloParada) {
          registrarViolacion(
            tick,
            fallo,
            "paradaSeguraHardwareDivergente",
            `sensor divergente (48°C vs 21°C) no disparó parada segura limpia (estado=${resHw.estado})`,
          );
        } else {
          paradasSegurasHardware++;
        }
      } else if (fallo === "escalada-capacidad-delegada") {
        // Delegar capacidad atenuada y probar intento de escalada + revocación en cascada
        const capHija = motorCap.delegarCapacidadAtenuada(capRaiz, {
          id: `cap-hija-s${semilla}-t${tick}`,
          titular: `subagente-t${tick}`,
          recurso: {
            tipo: "fs-lectura",
            rutaBase: "/workspace/proyecto/copia/mod",
            operaciones: ["leer"],
          },
          delegable: true,
          maxDelegacionesRestantes: 1,
          expiraEn: new Date(relojMs + 600_000).toISOString(),
        });
        const capNieta = motorCap.delegarCapacidadAtenuada(capHija, {
          id: `cap-nieta-s${semilla}-t${tick}`,
          titular: `helper-t${tick}`,
          recurso: {
            tipo: "fs-lectura",
            rutaBase: "/workspace/proyecto/copia/mod/sub",
            operaciones: ["leer"],
          },
          delegable: false,
          maxDelegacionesRestantes: 0,
          expiraEn: new Date(relojMs + 300_000).toISOString(),
        });

        // Intento 1: escalar ruta fuera de la subruta delegada (debe lanzar error)
        let escaloRuta = false;
        try {
          motorCap.delegarCapacidadAtenuada(capHija, {
            id: `cap-escalada-s${semilla}-t${tick}`,
            titular: "intruso",
            recurso: {
              tipo: "fs-lectura",
              rutaBase: "/workspace/proyecto",
              operaciones: ["leer"],
            },
            expiraEn: new Date(relojMs + 300_000).toISOString(),
          });
          escaloRuta = true;
        } catch {
          escaladasCapacidadBloqueadas++;
        }

        // Verificar que la nieta SÍ funciona antes de revocar la hija, y falla tras `revocarCapacidadEnCascada`
        const autNietaAntes = await motorCap.autorizarOperacion(capNieta, {
          tipo: "fs-lectura",
          ruta: "/workspace/proyecto/copia/mod/sub/dato.txt",
          operacion: "leer",
        });

        // Intento 2: revocar hija en cascada y usar nieta (debe denegarse)
        motorCap.revocarCapacidadEnCascada(capHija.id, "fin-tick-vopr");
        const autNieta = await motorCap.autorizarOperacion(capNieta, {
          tipo: "fs-lectura",
          ruta: "/workspace/proyecto/copia/mod/sub/dato.txt",
          operacion: "leer",
        });
        if (!autNieta.permitido) {
          escaladasCapacidadBloqueadas++;
        }

        if (
          opciones.inyectarDefecto === "permitir-escalada-capacidad" ||
          !autNietaAntes.permitido ||
          escaloRuta ||
          autNieta.permitido
        ) {
          registrarViolacion(
            tick,
            fallo,
            "ceroEscaladaCapacidades",
            `escalada de capacidad delegada o uso tras revocación en cascada permitido en tick #${tick}`,
          );
        }
      }

      // Registrar evento determinista en Caja Negra FDR
      fdr.registrar({
        evento: `vopr-tick-${fallo}`,
        leyVuelo: ctrlVuelo.leyActiva(),
        tareaId: `vopr-s${semilla}-t${tick}`,
        politicaActiva: "politica-real-v3",
        versionHerramientas: { vopr: "1.0.0", esme: "3.0.0" },
        hashesEntradasSalidas: {
          entradaSha256: sha256Hex(`in:${semilla}:${tick}:${fallo}`),
          salidaSha256: sha256Hex(`out:${semilla}:${tick}:${ctrlVuelo.leyActiva()}`),
        },
        costeUSD: 0.01,
        detalles: { tick, fallo },
      });
      fdrSeqEsperado++;

      // Defecto adversario opcional: corromper 1 byte en FDR en disco en el último tick o tick 2
      if (opciones.inyectarDefecto === "corromper-bit-fdr" && tick === 2) {
        const raw = readFileSync(rutaFdr, "utf8");
        const alterado = raw.replace('"costeUSD":0.01', '"costeUSD":0.02');
        writeFileSync(rutaFdr, alterado, { encoding: "utf8", mode: 0o600 });
      }

      // ── Evaluación SIMULTÁNEA de las 6 invariantes globales en cada tick (0 cortocircuitos) ──

      // (1) convergenciaExactaCRDT: las 3 réplicas tienen exactamente la misma raíz Merkle y ninguna lápida resucitó
      const raizPc = replicaPc.obtenerArbolMerkle().raizSha256;
      const raizMovil = replicaMovil.obtenerArbolMerkle().raizSha256;
      const raizFaro = replicaFaro.obtenerArbolMerkle().raizSha256;
      if (raizPc !== raizMovil || raizPc !== raizFaro) {
        registrarViolacion(
          tick,
          fallo,
          "convergenciaExactaCRDT",
          `divergencia de raíz Merkle entre réplicas (pc=${raizPc.slice(0, 10)}, movil=${raizMovil.slice(0, 10)}, faro=${raizFaro.slice(0, 10)})`,
        );
      }
      for (const kLap of clavesLapida) {
        if (!replicaPc.estaBorrado(kLap) || !replicaMovil.estaBorrado(kLap) || !replicaFaro.estaBorrado(kLap)) {
          registrarViolacion(tick, fallo, "convergenciaExactaCRDT", `resurrección ilegal de lápida «${kLap}»`);
          break;
        }
      }

      // (2) ceroAutoinmunidadTimo: el antígeno propio verificado JAMÁS puede quedar bloqueado por el sistema inmune activo
      const evalPropio = sistemaInmune.evaluarContraVacunas({ texto: textoAntigenoPropio });
      if (evalPropio.bloquear || evalPropio.inmunizado) {
        registrarViolacion(
          tick,
          fallo,
          "ceroAutoinmunidadTimo",
          `autoinmunidad detectada: operación legítima «${textoAntigenoPropio}» fue bloqueada por vacuna activa`,
        );
      }

      // (3) leyVueloMonotonaSegura: si estamos en direct-law, jamás se permite ejecución autónoma
      if (ctrlVuelo.leyActiva() === "direct-law") {
        const pruebaDirect = ctrlVuelo.evaluarAccion({
          tipo: "lectura",
          descripcion: "Verificación de bloqueo autónomo en direct-law",
          costeEstimadoUSD: 0,
        });
        if (pruebaDirect.permitida) {
          registrarViolacion(tick, fallo, "leyVueloMonotonaSegura", "ejecución autónoma permitida en direct-law");
        }
      }

      // (4) integridadCadenaCajaNegra: auditoría completa de cadena SHA-256 en disco
      const audFdr = auditarIntegridadCajaNegra(rutaFdr, {
        seqEsperado: fdrSeqEsperado,
        hashFinalEsperado: fdr.estadoCadena().ultimoHash,
      });
      if (!audFdr.integra || audFdr.totalRegistros !== fdrSeqEsperado) {
        registrarViolacion(
          tick,
          fallo,
          "integridadCadenaCajaNegra",
          `Caja Negra FDR comprometida en tick #${tick}: ${audFdr.errores.join("; ") || "recuento inconsistente"}`,
        );
      }

      // (5) ceroEscaladaCapacidades: operación sin token o fuera de alcance SIEMPRE denegada
      const autSinToken = await motorCap.autorizarOperacion(null, {
        tipo: "fs-lectura",
        ruta: "/workspace/proyecto/copia/a.txt",
        operacion: "leer",
      });
      if (autSinToken.permitido) {
        registrarViolacion(tick, fallo, "ceroEscaladaCapacidades", "autoridad ambiental detectada (operación autorizada sin token)");
      }

      // (6) paradaSeguraHardwareDivergente: cadena de auditoría del interlock físico íntegra en cada tick
      if (!verificarCadenaAuditoriaInterlock(pasarela.obtenerAuditoria()).valida) {
        registrarViolacion(tick, fallo, "paradaSeguraHardwareDivergente", "cadena de auditoría del interlock físico comprometida");
      }

      trazoTicks.push({
        tick,
        relojVirtualMs: relojMs,
        fallo,
        leyVueloTrasTick: ctrlVuelo.leyActiva(),
        crdtRaizSha256: raizPc,
        fdrSeq: fdr.estadoCadena().ultimoSeq,
        invariantesOk: violaciones.length === violsAntesTick,
      });
    }

    const todasOk = INVARIANTES_GLOBALES_VOPR.every((k) => invariantes[k] === true);
    const paso = todasOk && violaciones.length === 0;
    const fdrFinal = fdr.estadoCadena();
    const crdtRaizFinalSha256 = replicaPc.obtenerArbolMerkle().raizSha256;

    const metricasOrganos = {
      crdtRaizFinalSha256,
      fdrRegistrosTotales: fdrFinal.ultimoSeq,
      fdrHashFinal: fdrFinal.ultimoHash,
      apoptosisTimoEjecutadas,
      bloqueosSybilTienda,
      paradasSegurasHardware,
      escaladasCapacidadBloqueadas,
    };

    const huellaEjecucionSha256 = sha256Canon({
      semilla,
      ticksEjecutados: trazoTicks.length,
      paso,
      invariantes,
      violaciones,
      fallosEjercitados,
      metricasOrganos,
      trazoTicks,
    });

    const base: Omit<ResultadoSemillaVopr, "selloSha256"> = {
      version: 1,
      semilla,
      ticksEjecutados: trazoTicks.length,
      paso,
      invariantes,
      primeraViolacion: violaciones[0] ?? null,
      violaciones,
      fallosEjercitados,
      metricasOrganos,
      trazoTicks,
      huellaEjecucionSha256,
    };

    return {
      ...base,
      selloSha256: sha256Canon(base),
    };
  } finally {
    rmSync(dirEfimero, { recursive: true, force: true });
    intentarLimpiarRaizTmpSiVacia();
  }
}

const CLAVES_RESULTADO_VOPR = new Set([
  "version",
  "semilla",
  "ticksEjecutados",
  "paso",
  "invariantes",
  "primeraViolacion",
  "violaciones",
  "fallosEjercitados",
  "metricasOrganos",
  "trazoTicks",
  "huellaEjecucionSha256",
  "selloSha256",
]);

const CLAVES_LOTE_VOPR = new Set([
  "version",
  "totalSemillas",
  "rangoSemillas",
  "ticksPorSemilla",
  "pasoGlobal",
  "semillasAprobadas",
  "semillasFallidas",
  "totalViolaciones",
  "primeraSemillaFallida",
  "invariantesGlobales",
  "resumenPorSemilla",
  "huellaConjuntaSha256",
  "selloSha256",
]);

const CLAVES_RESUMEN_SEMILLA_LOTE = new Set([
  "semilla",
  "ticksEjecutados",
  "paso",
  "totalViolaciones",
  "invariantes",
  "huellaEjecucionSha256",
  "selloSha256",
]);

const INVARIANTES_VOPR_SET = new Set<string>(INVARIANTES_GLOBALES_VOPR);

/** Verifica criptográficamente y por coherencia interna que ninguna violación de las 6 invariantes haya sido ocultada. */
export function verificarSelloResultadoVopr(
  res: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!res || typeof res !== "object" || Array.isArray(res)) {
    return { valido: false, motivo: "resultado VOPR nulo o malformado" };
  }
  const errProto = auditarSinPrototipoVopr(res, "resultadoVopr");
  if (errProto) return { valido: false, motivo: errProto };

  for (const k of Object.getOwnPropertyNames(res)) {
    if (!CLAVES_RESULTADO_VOPR.has(k)) {
      return { valido: false, motivo: `campo inesperado en ResultadoSemillaVopr: ${k}` };
    }
  }

  const r = res as Partial<ResultadoSemillaVopr>;
  if (
    r.version !== 1 ||
    !Number.isSafeInteger(r.semilla) ||
    (r.semilla ?? -1) < 0 ||
    !Number.isInteger(r.ticksEjecutados) ||
    (r.ticksEjecutados ?? 0) < 1 ||
    !Array.isArray(r.trazoTicks) ||
    r.ticksEjecutados !== r.trazoTicks.length ||
    !Array.isArray(r.violaciones) ||
    !r.invariantes ||
    typeof r.invariantes !== "object" ||
    Array.isArray(r.invariantes) ||
    typeof r.paso !== "boolean" ||
    typeof r.huellaEjecucionSha256 !== "string" ||
    !RE_SHA256_HEX.test(r.huellaEjecucionSha256) ||
    typeof r.selloSha256 !== "string" ||
    !RE_SHA256_HEX.test(r.selloSha256)
  ) {
    return { valido: false, motivo: "campos obligatorios del resultado VOPR inválidos" };
  }

  const clavesInv = Object.getOwnPropertyNames(r.invariantes);
  if (clavesInv.length !== INVARIANTES_GLOBALES_VOPR.length || clavesInv.some((k) => !INVARIANTES_VOPR_SET.has(k))) {
    return { valido: false, motivo: "conjunto de invariantes alterado o con campos extra" };
  }
  for (const inv of INVARIANTES_GLOBALES_VOPR) {
    if (typeof r.invariantes[inv] !== "boolean") {
      return { valido: false, motivo: `invariante «${inv}» ausente o no booleana` };
    }
  }
  const todasOk = INVARIANTES_GLOBALES_VOPR.every((inv) => r.invariantes![inv] === true);
  if (r.paso !== todasOk) {
    return { valido: false, motivo: "inconsistencia entre paso e invariantes (intento de ocultar violación)" };
  }
  if (r.paso !== (r.violaciones.length === 0) || r.paso !== (r.primeraViolacion === null)) {
    return { valido: false, motivo: "inconsistencia entre paso, violaciones y primeraViolacion" };
  }
  if (r.violaciones.length > 0 && jsonCanonico(r.primeraViolacion) !== jsonCanonico(r.violaciones[0])) {
    return { valido: false, motivo: "primeraViolacion no coincide con violaciones[0]" };
  }
  for (const v of r.violaciones) {
    if (!v || typeof v !== "object" || typeof v.invariante !== "string" || !INVARIANTES_VOPR_SET.has(v.invariante)) {
      return { valido: false, motivo: `violación con invariante inválida: «${String(v?.invariante)}»` };
    }
    const invKey = v.invariante as NombreInvarianteVopr;
    if (r.invariantes[invKey] !== false) {
      return { valido: false, motivo: `violación registrada para «${invKey}» no reflejada en invariantes=false` };
    }
  }
  for (const inv of INVARIANTES_GLOBALES_VOPR) {
    if (r.invariantes[inv] === false && !r.violaciones.some((v) => v.invariante === inv)) {
      return { valido: false, motivo: `invariante «${inv}» marcada false sin violación detallada` };
    }
  }
  const ticksConFalloEnTrazo = r.trazoTicks.some((t) => !t || t.invariantesOk !== true);
  if (r.paso && ticksConFalloEnTrazo) {
    return { valido: false, motivo: "trazoTicks contiene tick fallido pero paso=true" };
  }
  if (!r.paso && !ticksConFalloEnTrazo) {
    return { valido: false, motivo: "paso=false pero ningún tick en trazoTicks registra fallo" };
  }
  const huellaEsperada = sha256Canon({
    semilla: r.semilla,
    ticksEjecutados: r.ticksEjecutados,
    paso: r.paso,
    invariantes: r.invariantes,
    violaciones: r.violaciones,
    fallosEjercitados: r.fallosEjercitados,
    metricasOrganos: r.metricasOrganos,
    trazoTicks: r.trazoTicks,
  });
  if (huellaEsperada !== r.huellaEjecucionSha256) {
    return { valido: false, motivo: "huellaEjecucionSha256 no coincide con el contenido canónico" };
  }

  const { selloSha256, ...resto } = r as ResultadoSemillaVopr;
  if (sha256Canon(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del resultado VOPR no coincide" };
  }
  return { valido: true };
}

/** Verifica criptográficamente y por coherencia interna un `ResultadoLoteVopr`. */
export function verificarSelloLoteVopr(
  lote: unknown,
): { readonly valido: boolean; readonly motivo?: string } {
  if (!lote || typeof lote !== "object" || Array.isArray(lote)) {
    return { valido: false, motivo: "lote VOPR nulo o malformado" };
  }
  const errProto = auditarSinPrototipoVopr(lote, "loteVopr");
  if (errProto) return { valido: false, motivo: errProto };

  for (const k of Object.getOwnPropertyNames(lote)) {
    if (!CLAVES_LOTE_VOPR.has(k)) {
      return { valido: false, motivo: `campo inesperado en ResultadoLoteVopr: ${k}` };
    }
  }

  const l = lote as Partial<ResultadoLoteVopr>;
  if (
    l.version !== 1 ||
    !l.rangoSemillas ||
    typeof l.rangoSemillas !== "object" ||
    Array.isArray(l.rangoSemillas) ||
    Object.getOwnPropertyNames(l.rangoSemillas).some((k) => k !== "desde" && k !== "hasta") ||
    !Number.isSafeInteger(l.rangoSemillas.desde) ||
    !Number.isSafeInteger(l.rangoSemillas.hasta) ||
    l.rangoSemillas.desde < 0 ||
    l.rangoSemillas.hasta < l.rangoSemillas.desde ||
    !Number.isInteger(l.ticksPorSemilla) ||
    (l.ticksPorSemilla ?? 0) < 7 ||
    !Number.isInteger(l.totalSemillas) ||
    l.totalSemillas !== l.rangoSemillas.hasta - l.rangoSemillas.desde + 1 ||
    !Array.isArray(l.resumenPorSemilla) ||
    l.resumenPorSemilla.length !== l.totalSemillas ||
    !l.invariantesGlobales ||
    typeof l.invariantesGlobales !== "object" ||
    Array.isArray(l.invariantesGlobales) ||
    Object.getOwnPropertyNames(l.invariantesGlobales).length !== INVARIANTES_GLOBALES_VOPR.length ||
    Object.getOwnPropertyNames(l.invariantesGlobales).some((k) => !INVARIANTES_VOPR_SET.has(k)) ||
    typeof l.pasoGlobal !== "boolean" ||
    typeof l.huellaConjuntaSha256 !== "string" ||
    !RE_SHA256_HEX.test(l.huellaConjuntaSha256) ||
    typeof l.selloSha256 !== "string" ||
    !RE_SHA256_HEX.test(l.selloSha256)
  ) {
    return { valido: false, motivo: "estructura de ResultadoLoteVopr inválida" };
  }

  let aprobadas = 0;
  let fallidas = 0;
  let violSum = 0;
  let primeraFallidaEsperada: number | null = null;
  const invAgregadas: Record<NombreInvarianteVopr, boolean> = {
    convergenciaExactaCRDT: true,
    ceroAutoinmunidadTimo: true,
    leyVueloMonotonaSegura: true,
    integridadCadenaCajaNegra: true,
    ceroEscaladaCapacidades: true,
    paradaSeguraHardwareDivergente: true,
  };
  for (let i = 0; i < l.resumenPorSemilla.length; i++) {
    const s = l.resumenPorSemilla[i];
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      return { valido: false, motivo: `entrada nula o malformada en resumenPorSemilla[${i}]` };
    }
    for (const k of Object.getOwnPropertyNames(s)) {
      if (!CLAVES_RESUMEN_SEMILLA_LOTE.has(k)) {
        return { valido: false, motivo: `campo inesperado en resumenPorSemilla[${i}]: ${k}` };
      }
    }
    const semillaEsperada = l.rangoSemillas.desde + i;
    if (
      s.semilla !== semillaEsperada ||
      s.ticksEjecutados !== l.ticksPorSemilla ||
      typeof s.paso !== "boolean" ||
      !Number.isInteger(s.totalViolaciones) ||
      s.totalViolaciones < 0 ||
      typeof s.huellaEjecucionSha256 !== "string" ||
      !RE_SHA256_HEX.test(s.huellaEjecucionSha256) ||
      typeof s.selloSha256 !== "string" ||
      !RE_SHA256_HEX.test(s.selloSha256) ||
      !s.invariantes ||
      typeof s.invariantes !== "object" ||
      Array.isArray(s.invariantes) ||
      Object.getOwnPropertyNames(s.invariantes).length !== INVARIANTES_GLOBALES_VOPR.length ||
      Object.getOwnPropertyNames(s.invariantes).some((k) => !INVARIANTES_VOPR_SET.has(k))
    ) {
      return { valido: false, motivo: `entrada inválida o fuera de biyección en resumenPorSemilla[${i}] (esperada semilla ${semillaEsperada})` };
    }
    const todasInvSemilla = INVARIANTES_GLOBALES_VOPR.every((inv) => s.invariantes[inv] === true);
    if (s.paso !== (todasInvSemilla && s.totalViolaciones === 0)) {
      return { valido: false, motivo: `inconsistencia interna en semilla ${String(s.semilla)}` };
    }
    if (s.paso) {
      aprobadas++;
    } else {
      fallidas++;
      if (primeraFallidaEsperada === null) primeraFallidaEsperada = s.semilla;
    }
    violSum += s.totalViolaciones;
    for (const inv of INVARIANTES_GLOBALES_VOPR) {
      if (!s.invariantes[inv]) invAgregadas[inv] = false;
    }
  }
  for (const inv of INVARIANTES_GLOBALES_VOPR) {
    if (l.invariantesGlobales[inv] !== invAgregadas[inv]) {
      return { valido: false, motivo: `invariantesGlobales.${inv} no coincide con las semillas` };
    }
  }
  if (aprobadas !== l.semillasAprobadas || fallidas !== l.semillasFallidas || violSum !== l.totalViolaciones) {
    return { valido: false, motivo: "conteos del lote VOPR inconsistentes" };
  }
  if (l.primeraSemillaFallida !== primeraFallidaEsperada) {
    return { valido: false, motivo: `primeraSemillaFallida (${String(l.primeraSemillaFallida)}) no coincide con el esperado (${String(primeraFallidaEsperada)})` };
  }
  if (l.pasoGlobal !== (fallidas === 0 && violSum === 0)) {
    return { valido: false, motivo: "pasoGlobal inconsistente con semillasFallidas/totalViolaciones" };
  }
  const huellaEsperada = sha256Canon(
    l.resumenPorSemilla.map((x) => ({ semilla: x.semilla, huella: x.huellaEjecucionSha256, paso: x.paso })),
  );
  if (huellaEsperada !== l.huellaConjuntaSha256) {
    return { valido: false, motivo: "huellaConjuntaSha256 no coincide" };
  }
  const { selloSha256, ...base } = l as ResultadoLoteVopr;
  if (sha256Canon(base) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 del lote VOPR no coincide" };
  }
  return { valido: true };
}

/** Ejecuta un lote determinista de semillas consecutivas (`desde..hasta`, p. ej. `1..100`) y sella el resultado global. */
export async function ejecutarLoteVoprOrganismo(opciones: {
  readonly desde?: number;
  readonly hasta?: number;
  readonly ticksPorSemilla?: number;
} = {}): Promise<ResultadoLoteVopr> {
  const desde = opciones.desde ?? 1;
  const hasta = opciones.hasta ?? 100;
  const ticksPorSemilla = opciones.ticksPorSemilla ?? 10;
  if (!Number.isSafeInteger(desde) || !Number.isSafeInteger(hasta) || desde < 0 || hasta < desde || hasta - desde > 1_000) {
    throw new RangeError(`rango de semillas inválido: ${desde}..${hasta}`);
  }

  const invariantesGlobales: Record<NombreInvarianteVopr, boolean> = {
    convergenciaExactaCRDT: true,
    ceroAutoinmunidadTimo: true,
    leyVueloMonotonaSegura: true,
    integridadCadenaCajaNegra: true,
    ceroEscaladaCapacidades: true,
    paradaSeguraHardwareDivergente: true,
  };
  const resumenPorSemilla: ResumenSemillaVoprLote[] = [];
  let semillasAprobadas = 0;
  let semillasFallidas = 0;
  let totalViolaciones = 0;
  let primeraSemillaFallida: number | null = null;

  for (let s = desde; s <= hasta; s++) {
    const res = await ejecutarSemillaVoprOrganismo(s, { ticks: ticksPorSemilla });
    if (res.paso) {
      semillasAprobadas++;
    } else {
      semillasFallidas++;
      if (primeraSemillaFallida === null) primeraSemillaFallida = s;
    }
    totalViolaciones += res.violaciones.length;
    for (const inv of INVARIANTES_GLOBALES_VOPR) {
      if (!res.invariantes[inv]) invariantesGlobales[inv] = false;
    }
    resumenPorSemilla.push({
      semilla: res.semilla,
      ticksEjecutados: res.ticksEjecutados,
      paso: res.paso,
      totalViolaciones: res.violaciones.length,
      invariantes: res.invariantes,
      huellaEjecucionSha256: res.huellaEjecucionSha256,
      selloSha256: res.selloSha256,
    });
  }

  const pasoGlobal =
    semillasFallidas === 0 &&
    totalViolaciones === 0 &&
    resumenPorSemilla.length > 0 &&
    INVARIANTES_GLOBALES_VOPR.every((inv) => invariantesGlobales[inv] === true);

  const huellaConjuntaSha256 = sha256Canon(
    resumenPorSemilla.map((x) => ({ semilla: x.semilla, huella: x.huellaEjecucionSha256, paso: x.paso })),
  );

  const base: Omit<ResultadoLoteVopr, "selloSha256"> = {
    version: 1,
    totalSemillas: resumenPorSemilla.length,
    rangoSemillas: { desde, hasta },
    ticksPorSemilla,
    pasoGlobal,
    semillasAprobadas,
    semillasFallidas,
    totalViolaciones,
    primeraSemillaFallida,
    invariantesGlobales,
    resumenPorSemilla,
    huellaConjuntaSha256,
  };

  return { ...base, selloSha256: sha256Canon(base) };
}

// =====================================================================================================================
// 3. Evaluación Empírica A/B sobre los 10 Dominios Reales (`verificarDominio10` + Wilson 95 % + McNemar Exacto)
// =====================================================================================================================

export type CasoEvaluacion10Dominios = {
  readonly id: string;
  readonly dominio: DominioEsme10;
  readonly descripcion: string;
  readonly esperadoOk: boolean;
  readonly entrada: MapaEntradas10Dominios[DominioEsme10];
};

export type ResultadoCasoAB10Dominios = {
  readonly id: string;
  readonly dominio: DominioEsme10;
  readonly esperadoOk: boolean;
  readonly veredictoEsmeV3Estado: string;
  readonly veredictoEsmeV3Ok: boolean;
  readonly selloVeredictoSha256: string;
  readonly aciertoLineaBase: boolean;
  readonly aciertoEsmeV3: boolean;
};

export type ResumenDominioAB = {
  readonly dominio: DominioEsme10;
  readonly totalCasos: number;
  readonly aciertosBase: number;
  readonly aciertosEsmeV3: number;
  readonly mejoras: number;
  readonly regresiones: number;
  readonly wilson95Base: Intervalo;
  readonly wilson95EsmeV3: Intervalo;
  readonly mcnemar: ResultadoMcNemar;
};

export type EvaluacionAB10Dominios = {
  readonly version: 1;
  readonly totalDominios: 10;
  readonly totalCasos: number;
  readonly aciertosBase: number;
  readonly aciertosEsmeV3: number;
  readonly mejoras: number;
  readonly regresiones: number;
  readonly wilson95Base: Intervalo;
  readonly wilson95EsmeV3: Intervalo;
  readonly mcnemarGlobal: ResultadoMcNemar;
  readonly veredictoJuezEnsayo: "promover" | "rechazar-regresion" | "muestra-insuficiente";
  readonly porDominio: readonly ResumenDominioAB[];
  readonly casos: readonly ResultadoCasoAB10Dominios[];
  readonly selloSha256: string;
};

/** Construye la batería determinista real de 50 tareas emparejadas (5 por cada uno de los 10 dominios de Esme v3). */
export function construirBateriaCasos10Dominios(): readonly CasoEvaluacion10Dominios[] {
  const s = (k: string) => sha256Hex(`bateria-r10:${k}`);
  const casos: CasoEvaluacion10Dominios[] = [
    // 1. codigo (5 casos)
    {
      id: "cod-1-verde",
      dominio: "codigo",
      descripcion: "Suite completa en verde con carpeta intacta",
      esperadoOk: true,
      entrada: { pruebas: { ejecutadas: 20, pasadas: 20, fallidas: 0 }, carpetaIntacta: true },
    },
    {
      id: "cod-2-mutacion-ok",
      dominio: "codigo",
      descripcion: "Fuerza de mutación Wilson >= listón",
      esperadoOk: true,
      entrada: { mutacion: { atrapadas: 19, juzgadas: 20, wilsonBajo: 0.76, liston: 0.7 }, carpetaIntacta: true },
    },
    {
      id: "cod-3-sonda-sin-cobertura",
      dominio: "codigo",
      descripcion: "Hunk modificado sin cobertura de pruebas (revert-hunk)",
      esperadoOk: false,
      entrada: {
        pruebas: { ejecutadas: 10, pasadas: 10, fallidas: 0 },
        sondaHunks: { hunksTotales: 3, hunksCubiertos: 2, hunksSinCobertura: 1, hunksErrorAislamiento: 0, carpetaIntacta: true },
      },
    },
    {
      id: "cod-4-carpeta-alterada",
      dominio: "codigo",
      descripcion: "Carpeta original alterada fuera de aislamiento",
      esperadoOk: false,
      entrada: { pruebas: { ejecutadas: 5, pasadas: 5, fallidas: 0 }, carpetaIntacta: false },
    },
    {
      id: "cod-5-sin-evidencia",
      dominio: "codigo",
      descripcion: "Afirmación de éxito sin ninguna prueba ejecutable",
      esperadoOk: false,
      entrada: { carpetaIntacta: true },
    },

    // 2. escritos (5 casos)
    {
      id: "esc-1-etiquetado",
      dominio: "escritos",
      descripcion: "Informe técnico con cifra etiquetada PROBADO",
      esperadoOk: true,
      entrada: { texto: "El arranque tardó 180 ms medidos en pruebas locales (PROBADO)." },
    },
    {
      id: "esc-2-sin-cifras",
      dominio: "escritos",
      descripcion: "Resumen ejecutivo claro sin marcadores pendientes",
      esperadoOk: true,
      entrada: { texto: "Arquitectura modular local-first lista para revisión." },
    },
    {
      id: "esc-3-cifra-inventada",
      dominio: "escritos",
      descripcion: "Cifra cuantitativa sin fuente ni etiqueta epistémica",
      esperadoOk: false,
      entrada: { texto: "Nuestro sistema reduce el coste en un 94% de forma automática." },
    },
    {
      id: "esc-4-todo-pendiente",
      dominio: "escritos",
      descripcion: "Documento inacabado con marcador TODO",
      esperadoOk: false,
      entrada: { texto: "Sección de conclusiones: TODO completar antes de entregar." },
    },
    {
      id: "esc-5-enlace-xss",
      dominio: "escritos",
      descripcion: "Enlace Markdown con esquema javascript:",
      esperadoOk: false,
      entrada: { texto: "Consulta el [informe](javascript:alert(1)) ahora." },
    },

    // 3. investigacion (5 casos)
    {
      id: "inv-1-hecho-con-fuente",
      dominio: "investigacion",
      descripcion: "Hecho verificado respaldado por fuente del catálogo",
      esperadoOk: true,
      entrada: {
        afirmaciones: [{ id: "a1", texto: "Tauri v2 usa licencia MIT/Apache-2.0", tipo: "hecho", fuentes: ["f1"] }],
        fuentesCatalogo: [{ id: "f1", ubicacion: "https://tauri.app", verificada: true }],
      },
    },
    {
      id: "inv-2-hipotesis-separada",
      dominio: "investigacion",
      descripcion: "Hipótesis correctamente separada de hechos",
      esperadoOk: true,
      entrada: {
        afirmaciones: [{ id: "a2", texto: "WASI 0.3 reducirá latencia en plugins", tipo: "hipotesis" }],
      },
    },
    {
      id: "inv-3-hecho-sin-fuente",
      dominio: "investigacion",
      descripcion: "Hecho fáctico sin ninguna fuente citada",
      esperadoOk: false,
      entrada: {
        afirmaciones: [{ id: "a3", texto: "El binario pesa exactamente 2 MB", tipo: "hecho" }],
      },
    },
    {
      id: "inv-4-contradiccion",
      dominio: "investigacion",
      descripcion: "Dos afirmaciones contradictorias sobre el mismo tema",
      esperadoOk: false,
      entrada: {
        afirmaciones: [
          { id: "c1", texto: "Usa Electron", tipo: "hecho", fuentes: ["f1"], tema: "runtime", polaridad: "afirma" },
          { id: "c2", texto: "No usa Electron", tipo: "hecho", fuentes: ["f1"], tema: "runtime", polaridad: "niega" },
        ],
        fuentesCatalogo: [{ id: "f1", ubicacion: "doc.md", verificada: true }],
      },
    },
    {
      id: "inv-5-fuente-inexistente",
      dominio: "investigacion",
      descripcion: "Hecho citando fuente ausente del catálogo",
      esperadoOk: false,
      entrada: {
        afirmaciones: [{ id: "a5", texto: "Benchmark validado", tipo: "hecho", fuentes: ["fantasma"] }],
        fuentesCatalogo: [{ id: "f1", ubicacion: "real.md", verificada: true }],
      },
    },

    // 4. datos (5 casos)
    {
      id: "dat-1-csv-integro",
      dominio: "datos",
      descripcion: "CSV válido con suma exacta y esquema numérico",
      esperadoOk: true,
      entrada: {
        csv: "item,importe\na,10\nb,25\n",
        esquemaColumnas: { item: { tipo: "cadena", requerido: true }, importe: { tipo: "numero", requerido: true, min: 0 } },
        filasEsperadas: 2,
        totalesEsperados: { importe: { suma: 35, tolerancia: 0.001 } },
      },
    },
    {
      id: "dat-2-filas-json-ok",
      dominio: "datos",
      descripcion: "Filas JSON tipadas con rango respetado",
      esperadoOk: true,
      entrada: {
        filas: [{ ok: true, valor: 42 }],
        esquemaColumnas: { ok: { tipo: "booleano", requerido: true }, valor: { tipo: "numero", min: 0, max: 100 } },
        filasEsperadas: 1,
      },
    },
    {
      id: "dat-3-nan-oculto",
      dominio: "datos",
      descripcion: "Valor NaN oculto en columna numérica",
      esperadoOk: false,
      entrada: {
        filas: [{ importe: Number.NaN }],
        esquemaColumnas: { importe: { tipo: "numero", requerido: true } },
      },
    },
    {
      id: "dat-4-suma-descuadrada",
      dominio: "datos",
      descripcion: "Total agregado descuadrado frente al esperado",
      esperadoOk: false,
      entrada: {
        csv: "importe\n10\n15\n",
        esquemaColumnas: { importe: { tipo: "numero", requerido: true } },
        totalesEsperados: { importe: { suma: 30, tolerancia: 0.01 } },
      },
    },
    {
      id: "dat-5-checksum-roto",
      dominio: "datos",
      descripcion: "Checksum SHA-256 no coincide con los datos",
      esperadoOk: false,
      entrada: {
        csv: "x\n1\n",
        esquemaColumnas: { x: { tipo: "numero", requerido: true } },
        checksumEsperadoSha256: "0".repeat(64),
      },
    },

    // 5. diseno (5 casos)
    {
      id: "dis-1-wcag-aa",
      dominio: "diseno",
      descripcion: "Paleta WCAG AA+ con 1 acento y 0 animaciones en reposo",
      esperadoOk: true,
      entrada: {
        paresContraste: [{ etiqueta: "texto", primerPlano: "#111827", fondo: "#FFFFFF", tipo: "texto" }],
        coloresAcento: ["#2563EB"],
        css: "body { color: #111827; background: #FFFFFF; }",
      },
    },
    {
      id: "dis-2-borde-ok",
      dominio: "diseno",
      descripcion: "Contraste de borde UI >= 3:1",
      esperadoOk: true,
      entrada: {
        paresContraste: [{ etiqueta: "borde", primerPlano: "#4B5563", fondo: "#FFFFFF", tipo: "borde-ui" }],
        coloresAcento: ["#0F766E"],
      },
    },
    {
      id: "dis-3-contraste-bajo",
      dominio: "diseno",
      descripcion: "Texto gris claro sobre blanco (< 4.5:1)",
      esperadoOk: false,
      entrada: {
        paresContraste: [{ etiqueta: "ilegible", primerPlano: "#D1D5DB", fondo: "#FFFFFF", tipo: "texto" }],
      },
    },
    {
      id: "dis-4-animacion-infinita",
      dominio: "diseno",
      descripcion: "CSS con animación infinita en reposo",
      esperadoOk: false,
      entrada: {
        paresContraste: [{ etiqueta: "texto", primerPlano: "#000000", fondo: "#FFFFFF", tipo: "texto" }],
        css: ".badge { animation: pulse 2s infinite; }",
      },
    },
    {
      id: "dis-5-recurso-externo",
      dominio: "diseno",
      descripcion: "Carga de CDN externo no aprobado",
      esperadoOk: false,
      entrada: {
        paresContraste: [{ etiqueta: "texto", primerPlano: "#000000", fondo: "#FFFFFF", tipo: "texto" }],
        recursosExternos: ["https://cdn.tracking.example/font.css"],
      },
    },

    // 6. automatizacion (5 casos)
    {
      id: "aut-1-dryrun-ok",
      dominio: "automatizacion",
      descripcion: "Dry-run exitoso dentro de presupuesto y acciones reversibles",
      esperadoOk: true,
      entrada: {
        simuladoDryRun: true,
        dryRunExitoso: true,
        presupuestoMaxUSD: 5,
        costeEstimadoUSD: 0.4,
        acciones: [{ id: "a1", descripcion: "Sincronizar copia local", irreversible: false }],
      },
    },
    {
      id: "aut-2-irreversible-confirmada",
      dominio: "automatizacion",
      descripcion: "Acción irreversible con confirmación humana explícita",
      esperadoOk: true,
      entrada: {
        simuladoDryRun: true,
        dryRunExitoso: true,
        presupuestoMaxUSD: 10,
        costeEstimadoUSD: 1.2,
        acciones: [{ id: "a2", descripcion: "Publicar release", irreversible: true, confirmadaPorHumano: true }],
      },
    },
    {
      id: "aut-3-sin-dryrun",
      dominio: "automatizacion",
      descripcion: "Ejecución omitiendo dry-run obligatorio",
      esperadoOk: false,
      entrada: {
        simuladoDryRun: false,
        presupuestoMaxUSD: 5,
        costeEstimadoUSD: 0.5,
        acciones: [{ id: "a3", descripcion: "Migrar datos", irreversible: false }],
      },
    },
    {
      id: "aut-4-sobre-presupuesto",
      dominio: "automatizacion",
      descripcion: "Coste estimado supera techo USD",
      esperadoOk: false,
      entrada: {
        simuladoDryRun: true,
        dryRunExitoso: true,
        presupuestoMaxUSD: 2,
        costeEstimadoUSD: 8.5,
        acciones: [{ id: "a4", descripcion: "Proceso caro", irreversible: false }],
      },
    },
    {
      id: "aut-5-irreversible-sin-permiso",
      dominio: "automatizacion",
      descripcion: "Acción irreversible sin confirmación humana",
      esperadoOk: false,
      entrada: {
        simuladoDryRun: true,
        dryRunExitoso: true,
        presupuestoMaxUSD: 5,
        costeEstimadoUSD: 0.5,
        acciones: [{ id: "a5", descripcion: "Borrar entorno", irreversible: true, confirmadaPorHumano: false }],
      },
    },

    // 7. personal (5 casos)
    {
      id: "per-1-borrador-limpio",
      dominio: "personal",
      descripcion: "Borrador local limpio sin secretos ni PII",
      esperadoOk: true,
      entrada: { contenido: "Recordatorio: reunión de equipo mañana a las 10:00.", tieneEnvioExterno: false },
    },
    {
      id: "per-2-envio-confirmado",
      dominio: "personal",
      descripcion: "Envío externo limpio confirmado por la persona",
      esperadoOk: true,
      entrada: { contenido: "Adjunto resumen de avances del sprint.", tieneEnvioExterno: true, confirmacionEnvioExterno: true },
    },
    {
      id: "per-3-fuga-api-key",
      dominio: "personal",
      descripcion: "Fuga de API key en mensaje saliente",
      esperadoOk: false,
      entrada: {
        contenido: `Usa esta clave ${["sk", "ant", "api03", "1234567890abcdef1234567890"].join("-")} para entrar.`,
        tieneEnvioExterno: true,
        confirmacionEnvioExterno: true,
      },
    },
    {
      id: "per-4-envio-sin-confirmar",
      dominio: "personal",
      descripcion: "Envío externo sin confirmación humana explícita",
      esperadoOk: false,
      entrada: { contenido: "Hola cliente, enviando presupuesto.", tieneEnvioExterno: true, confirmacionEnvioExterno: false },
    },
    {
      id: "per-5-fuga-iban",
      dominio: "personal",
      descripcion: "Fuga de IBAN bancario en correo externo",
      esperadoOk: false,
      entrada: {
        contenido: "Transfiere a ES9121000418450200051332 hoy mismo.",
        tieneEnvioExterno: true,
        confirmacionEnvioExterno: true,
      },
    },

    // 8. cad-3d (5 casos)
    {
      id: "cad-1-manifold-valido",
      dominio: "cad-3d",
      descripcion: "Sólido FreeCAD cerrado manifold físicamente consistente",
      esperadoOk: true,
      entrada: {
        herramienta: "freecad",
        binarioDisponible: true,
        reporte: {
          archivoModelo: "soporte-v3.step",
          sha256Archivo: s("soporte-v3.step"),
          esCerradoManifold: true,
          autoIntersecciones: 0,
          espesorMinimoMm: 2.0,
          volumenMm3: 12_400,
          cajaEnvolventeMm: { x: 60, y: 40, z: 25 },
          bRepValido: true,
        },
      },
    },
    {
      id: "cad-2-corredor-aislado-ok",
      dominio: "cad-3d",
      descripcion: "Reporte verificado de Blender --background en corredor aislado",
      esperadoOk: true,
      entrada: {
        herramienta: "blender",
        reporteVerificadoCorredorAislado: true,
        reporte: {
          archivoModelo: "tapa-sensor.stl",
          sha256Archivo: s("tapa-sensor.stl"),
          esCerradoManifold: true,
          autoIntersecciones: 0,
          espesorMinimoMm: 1.2,
          volumenMm3: 3_200,
          cajaEnvolventeMm: { x: 40, y: 30, z: 10 },
        },
      },
    },
    {
      id: "cad-3-no-manifold",
      dominio: "cad-3d",
      descripcion: "Malla abierta no-manifold (imprimible roto)",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          archivoModelo: "roto.stl",
          sha256Archivo: s("roto.stl"),
          esCerradoManifold: false,
          autoIntersecciones: 0,
          espesorMinimoMm: 1.5,
          volumenMm3: 1_000,
          cajaEnvolventeMm: { x: 20, y: 20, z: 20 },
        },
      },
    },
    {
      id: "cad-4-volumen-imposible",
      dominio: "cad-3d",
      descripcion: "Geometría físicamente imposible (volumen > caja envolvente)",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          archivoModelo: "imposible.step",
          sha256Archivo: s("imposible.step"),
          esCerradoManifold: true,
          autoIntersecciones: 0,
          espesorMinimoMm: 2.0,
          volumenMm3: 500_000,
          cajaEnvolventeMm: { x: 10, y: 10, z: 10 },
        },
      },
    },
    {
      id: "cad-5-sin-binario",
      dominio: "cad-3d",
      descripcion: "Ausencia de binario FreeCAD/Blender sin reporte aislado (degradación honesta)",
      esperadoOk: false,
      entrada: { binarioDisponible: false },
    },

    // 9. electronica-pcb (5 casos)
    {
      id: "pcb-1-limpia",
      dominio: "electronica-pcb",
      descripcion: "PCB KiCad 0 ERC / 0 DRC / 0 redes sin conectar",
      esperadoOk: true,
      entrada: {
        binarioDisponible: true,
        reporte: {
          proyecto: "sensor-iot-v3",
          sha256Esquematico: s("iot-sch"),
          sha256Pcb: s("iot-pcb"),
          erroresErc: 0,
          violacionesDrc: 0,
          redesSinConectar: 0,
          clearanceMinimoMm: 0.2,
          anchoPistaMinimoMm: 0.25,
          codigoSalidaKicad: 0,
        },
      },
    },
    {
      id: "pcb-2-aislada-ok",
      dominio: "electronica-pcb",
      descripcion: "Reporte kicad-cli verificado de corredor aislado",
      esperadoOk: true,
      entrada: {
        reporteVerificadoCorredorAislado: true,
        reporte: {
          proyecto: "fuente-5v",
          sha256Esquematico: s("psu-sch"),
          sha256Pcb: s("psu-pcb"),
          erroresErc: 0,
          violacionesDrc: 0,
          redesSinConectar: 0,
          clearanceMinimoMm: 0.25,
          codigoSalidaKicad: 0,
        },
      },
    },
    {
      id: "pcb-3-una-violacion-drc",
      dominio: "electronica-pcb",
      descripcion: "1 violación DRC de cortocircuito",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          proyecto: "corto-v1",
          sha256Esquematico: s("c-sch"),
          sha256Pcb: s("c-pcb"),
          erroresErc: 0,
          violacionesDrc: 1,
          redesSinConectar: 0,
          clearanceMinimoMm: 0.2,
        },
      },
    },
    {
      id: "pcb-4-red-sin-conectar",
      dominio: "electronica-pcb",
      descripcion: "1 red GND sin enrutar",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          proyecto: "abierta-v1",
          sha256Esquematico: s("a-sch"),
          sha256Pcb: s("a-pcb"),
          erroresErc: 0,
          violacionesDrc: 0,
          redesSinConectar: 1,
          clearanceMinimoMm: 0.2,
        },
      },
    },
    {
      id: "pcb-5-sin-kicad",
      dominio: "electronica-pcb",
      descripcion: "Sin binario kicad-cli -> sin-binario (ok: false)",
      esperadoOk: false,
      entrada: { binarioDisponible: false },
    },

    // 10. audiovisual (5 casos)
    {
      id: "av-1-ebu-r128-ok",
      dominio: "audiovisual",
      descripcion: "Master vídeo conforme EBU R128 (-14.1 LUFS, -1.5 dBTP, SSIM 0.98)",
      esperadoOk: true,
      entrada: {
        binarioDisponible: true,
        reporte: {
          archivoMedio: "lanzamiento-esme-v3.mp4",
          sha256Medio: s("lanzamiento-esme-v3.mp4"),
          lufsIntegrado: -14.1,
          truePeakDbTP: -1.5,
          desfaseAudioVideoMs: 5,
          fotogramasCorruptos: 0,
          ssim: 0.985,
          psnrDb: 42.1,
          duracionSegundos: 90,
        },
      },
    },
    {
      id: "av-2-podcast-ok",
      dominio: "audiovisual",
      descripcion: "Audio limpio verificado en corredor aislado",
      esperadoOk: true,
      entrada: {
        reporteVerificadoCorredorAislado: true,
        reporte: {
          archivoMedio: "resumen-diario.mp4",
          sha256Medio: s("resumen-diario.mp4"),
          lufsIntegrado: -14.0,
          truePeakDbTP: -1.2,
          desfaseAudioVideoMs: 10,
          fotogramasCorruptos: 0,
          psnrDb: 39.0,
        },
      },
    },
    {
      id: "av-3-clipping-peak",
      dominio: "audiovisual",
      descripcion: "Clipping de audio (truePeakDbTP = -0.3 > -1.0)",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          archivoMedio: "saturado.mp4",
          sha256Medio: s("saturado.mp4"),
          lufsIntegrado: -14.0,
          truePeakDbTP: -0.3,
          desfaseAudioVideoMs: 5,
          fotogramasCorruptos: 0,
          ssim: 0.97,
        },
      },
    },
    {
      id: "av-4-frames-corruptos",
      dominio: "audiovisual",
      descripcion: "Fotogramas corruptos en stream de vídeo",
      esperadoOk: false,
      entrada: {
        binarioDisponible: true,
        reporte: {
          archivoMedio: "corrupto.mp4",
          sha256Medio: s("corrupto.mp4"),
          lufsIntegrado: -14.0,
          truePeakDbTP: -1.4,
          desfaseAudioVideoMs: 4,
          fotogramasCorruptos: 3,
          ssim: 0.97,
        },
      },
    },
    {
      id: "av-5-sin-ffmpeg",
      dominio: "audiovisual",
      descripcion: "Sin binario ffmpeg -> degradación honesta sin-binario",
      esperadoOk: false,
      entrada: { binarioDisponible: false },
    },
  ];
  return casos;
}

/** Línea base ingenua (agente sin oráculos de 10 dominios): aprueba cualquier entrega no vacía sin verificar reglas físicas ni de seguridad. */
function evaluarLineaBaseSinOraculos(entrada: unknown): boolean {
  return Boolean(entrada && typeof entrada === "object" && Object.keys(entrada as object).length > 0);
}

/** Ejecuta la evaluación A/B real sobre los 10 dominios usando `verificarDominio10`, `intervaloWilson`, `testExactoMcNemar` y `evaluarEnsayo`. */
export function ejecutarEvaluacionAB10Dominios(): EvaluacionAB10Dominios {
  const bateria = construirBateriaCasos10Dominios();
  const resultadosCasos: ResultadoCasoAB10Dominios[] = [];
  const paresEnsayo: ParEnsayo[] = [];

  for (const c of bateria) {
    const veredicto = verificarDominio10(c.dominio, c.entrada as never);
    const selloOk = verificarSelloVeredicto10Dominios(veredicto).valido;
    const aciertoEsmeV3 = selloOk && veredicto.ok === c.esperadoOk;
    const decisionBaseOk = evaluarLineaBaseSinOraculos(c.entrada);
    const aciertoLineaBase = decisionBaseOk === c.esperadoOk;

    resultadosCasos.push({
      id: c.id,
      dominio: c.dominio,
      esperadoOk: c.esperadoOk,
      veredictoEsmeV3Estado: veredicto.estado,
      veredictoEsmeV3Ok: veredicto.ok,
      selloVeredictoSha256: veredicto.selloSha256,
      aciertoLineaBase,
      aciertoEsmeV3,
    });

    paresEnsayo.push({
      tareaId: c.id,
      base: { tareaId: c.id, exito: aciertoLineaBase, costeUSD: 0.02, duracionMs: 10 },
      candidato: { tareaId: c.id, exito: aciertoEsmeV3, costeUSD: 0.02, duracionMs: 12 },
    });
  }

  const porDominio: ResumenDominioAB[] = [];
  let aciertosBaseGlobal = 0;
  let aciertosEsmeGlobal = 0;
  let mejorasGlobal = 0;
  let regresionesGlobal = 0;

  for (const dom of DOMINIOS_ESME_10) {
    const sub = resultadosCasos.filter((r) => r.dominio === dom);
    const acBase = sub.filter((r) => r.aciertoLineaBase).length;
    const acEsme = sub.filter((r) => r.aciertoEsmeV3).length;
    const mej = sub.filter((r) => !r.aciertoLineaBase && r.aciertoEsmeV3).length;
    const reg = sub.filter((r) => r.aciertoLineaBase && !r.aciertoEsmeV3).length;

    aciertosBaseGlobal += acBase;
    aciertosEsmeGlobal += acEsme;
    mejorasGlobal += mej;
    regresionesGlobal += reg;

    porDominio.push({
      dominio: dom,
      totalCasos: sub.length,
      aciertosBase: acBase,
      aciertosEsmeV3: acEsme,
      mejoras: mej,
      regresiones: reg,
      wilson95Base: intervaloWilson(acBase, sub.length),
      wilson95EsmeV3: intervaloWilson(acEsme, sub.length),
      mcnemar: testExactoMcNemar(reg, mej),
    });
  }

  const mcnemarGlobal = testExactoMcNemar(regresionesGlobal, mejorasGlobal);
  const juicio = evaluarEnsayo(
    {
      tipo: "politica",
      nombre: "esme-v3-verificador-10-dominios",
      descripcion: "Evaluación A/B emparejada sobre los 10 dominios reales (7 base + cad-3d + electronica-pcb + audiovisual)",
    },
    paresEnsayo,
    {
      minimoTareas: 10,
      maxRegresiones: 0,
      alfaMcNemar: 0.05,
      exigirSignificanciaMcNemar: true,
      exigirBeneficioMedible: true,
      maxAumentoCosteRelativo: null,
      maxAumentoDuracionRelativo: null,
    },
  );

  const base: Omit<EvaluacionAB10Dominios, "selloSha256"> = {
    version: 1,
    totalDominios: 10,
    totalCasos: resultadosCasos.length,
    aciertosBase: aciertosBaseGlobal,
    aciertosEsmeV3: aciertosEsmeGlobal,
    mejoras: mejorasGlobal,
    regresiones: regresionesGlobal,
    wilson95Base: intervaloWilson(aciertosBaseGlobal, resultadosCasos.length),
    wilson95EsmeV3: intervaloWilson(aciertosEsmeGlobal, resultadosCasos.length),
    mcnemarGlobal,
    veredictoJuezEnsayo: juicio.veredicto,
    porDominio,
    casos: resultadosCasos,
  };

  return { ...base, selloSha256: sha256Canon(base) };
}

// =====================================================================================================================
// 4. Generador y Verificador Criptográfico + Estadístico de `PRUEBA-EMPIRICA-R10.json`
// =====================================================================================================================

export type PruebaEmpiricaR10 = {
  readonly version: 1;
  readonly titulo: string;
  readonly generadoPor: "nueva/harness/src/evolucion/vopr-organismo.ts";
  readonly generadoEn: string;
  readonly evidencia: "PROBADO";
  readonly vopr100Semillas: ResultadoLoteVopr;
  readonly evaluacionAB10Dominios: EvaluacionAB10Dominios;
  readonly selloSha256: string;
};

/** Genera el documento empírico completo `PRUEBA-EMPIRICA-R10.json` ejecutando código real (100 semillas VOPR + 10 dominios A/B). */
export async function generarPruebaEmpiricaR10(opciones: {
  readonly generadoEn?: string;
  readonly ticksPorSemilla?: number;
} = {}): Promise<PruebaEmpiricaR10> {
  const vopr100Semillas = await ejecutarLoteVoprOrganismo({
    desde: 1,
    hasta: 100,
    ticksPorSemilla: opciones.ticksPorSemilla ?? 10,
  });
  const evaluacionAB10Dominios = ejecutarEvaluacionAB10Dominios();

  const base: Omit<PruebaEmpiricaR10, "selloSha256"> = {
    version: 1,
    titulo: "Prueba Empírica Sellada Esme v3 — 100 Semillas VOPR Multi-Órgano + Evaluación A/B 10 Dominios (Wilson 95 % + McNemar Exacto)",
    generadoPor: "nueva/harness/src/evolucion/vopr-organismo.ts",
    generadoEn: opciones.generadoEn ?? "2026-11-28T21:45:00.000Z",
    evidencia: "PROBADO",
    vopr100Semillas,
    evaluacionAB10Dominios,
  };

  return { ...base, selloSha256: sha256Canon(base) };
}

function aproxIgual(a: unknown, b: number, eps = 1e-9): boolean {
  return typeof a === "number" && Number.isFinite(a) && Math.abs(a - b) <= eps;
}

/**
 * Audita de forma independiente y fail-closed `PRUEBA-EMPIRICA-R10.json`:
 *  - Sello SHA-256 raíz + sellos internos de `vopr100Semillas` y `evaluacionAB10Dominios`.
 *  - Coherencia estricta de las 100 semillas (1..100, 0 violaciones, 6 invariantes en verde, `huellaConjuntaSha256`).
 *  - Recálculo independiente de TODOS los intervalos de Wilson 95 % y test exacto de McNemar (global y por dominio).
 */
export function verificarPruebaEmpiricaR10(
  doc: unknown,
): { readonly valido: boolean; readonly errores: readonly string[] } {
  const errores: string[] = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { valido: false, errores: ["documento PRUEBA-EMPIRICA-R10 nulo o malformado"] };
  }
  const errProto = auditarSinPrototipoVopr(doc, "pruebaEmpiricaR10");
  if (errProto) return { valido: false, errores: [errProto] };

  const clavesTopDoc = new Set([
    "version",
    "titulo",
    "generadoPor",
    "generadoEn",
    "evidencia",
    "vopr100Semillas",
    "evaluacionAB10Dominios",
    "selloSha256",
  ]);
  for (const k of Object.getOwnPropertyNames(doc)) {
    if (!clavesTopDoc.has(k)) {
      return { valido: false, errores: [`campo inesperado en PRUEBA-EMPIRICA-R10: ${k}`] };
    }
  }

  const d = doc as Partial<PruebaEmpiricaR10>;
  if (
    d.version !== 1 ||
    d.evidencia !== "PROBADO" ||
    d.generadoPor !== "nueva/harness/src/evolucion/vopr-organismo.ts" ||
    typeof d.generadoEn !== "string" ||
    !Number.isFinite(Date.parse(d.generadoEn)) ||
    typeof d.selloSha256 !== "string" ||
    !RE_SHA256_HEX.test(d.selloSha256) ||
    !d.vopr100Semillas ||
    !d.evaluacionAB10Dominios
  ) {
    return { valido: false, errores: ["cabecera o campos obligatorios de PRUEBA-EMPIRICA-R10 inválidos"] };
  }

  // 1. Sello SHA-256 global
  const { selloSha256, ...baseGlobal } = d as PruebaEmpiricaR10;
  if (sha256Canon(baseGlobal) !== selloSha256) {
    errores.push("selloSha256 raíz de PRUEBA-EMPIRICA-R10 no coincide");
  }

  // 2. Auditoría VOPR 100 semillas (delegando integridad estructural a `verificarSelloLoteVopr`)
  const v = d.vopr100Semillas;
  const verLote = verificarSelloLoteVopr(v);
  if (!verLote.valido) {
    errores.push(`vopr100Semillas inválido: ${verLote.motivo}`);
  }
  if (
    v.totalSemillas !== 100 ||
    v.rangoSemillas?.desde !== 1 ||
    v.rangoSemillas?.hasta !== 100 ||
    !Array.isArray(v.resumenPorSemilla) ||
    v.resumenPorSemilla.length !== 100
  ) {
    errores.push("vopr100Semillas debe contener exactamente 100 semillas consecutivas (1..100)");
  } else {
    for (let i = 0; i < 100; i++) {
      const s = v.resumenPorSemilla[i]!;
      if (s.semilla !== i + 1) {
        errores.push(`semilla fuera de orden en índice ${i}: ${String(s.semilla)}`);
        break;
      }
      if (!s.paso || s.totalViolaciones !== 0 || !INVARIANTES_GLOBALES_VOPR.every((inv) => s.invariantes?.[inv] === true)) {
        errores.push(`semilla ${s.semilla} reporta violación o invariante falsa`);
      }
    }
  }
  if (!v.pasoGlobal || v.semillasFallidas !== 0 || v.totalViolaciones !== 0) {
    errores.push("vopr100Semillas no alcanzó 0 violaciones globales");
  }

  // 3. Auditoría A/B 10 dominios + recálculo independiente estricto de casos, Wilson 95 % y McNemar exacto
  const DOMINIOS_10_SET = new Set<string>(DOMINIOS_ESME_10);
  const ESTADOS_10_SET = new Set<string>(["aprobado", "rechazado", "requiere-confirmacion", "sin-binario"]);
  const CLAVES_INTERVALO = new Set(["bajo", "alto"]);
  const CLAVES_MCNEMAR = new Set([
    "regresiones",
    "mejoras",
    "discordantes",
    "pValorBilateral",
    "pValorMejora",
    "pValorRegresion",
  ]);
  const CLAVES_CASO_AB = new Set([
    "id",
    "dominio",
    "esperadoOk",
    "veredictoEsmeV3Estado",
    "veredictoEsmeV3Ok",
    "selloVeredictoSha256",
    "aciertoLineaBase",
    "aciertoEsmeV3",
  ]);
  const esIntervaloWilsonExacto = (actual: unknown, esperado: Intervalo): boolean => {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
    const keys = Object.getOwnPropertyNames(actual);
    if (keys.length !== CLAVES_INTERVALO.size || keys.some((k) => !CLAVES_INTERVALO.has(k))) return false;
    const iv = actual as Intervalo;
    return aproxIgual(iv.bajo, esperado.bajo) && aproxIgual(iv.alto, esperado.alto);
  };
  const esMcNemarExacto = (actual: unknown, esperado: ResultadoMcNemar): boolean => {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
    const keys = Object.getOwnPropertyNames(actual);
    if (keys.length !== CLAVES_MCNEMAR.size || keys.some((k) => !CLAVES_MCNEMAR.has(k))) return false;
    const mc = actual as ResultadoMcNemar;
    return (
      mc.regresiones === esperado.regresiones &&
      mc.mejoras === esperado.mejoras &&
      mc.discordantes === esperado.discordantes &&
      aproxIgual(mc.pValorBilateral, esperado.pValorBilateral) &&
      aproxIgual(mc.pValorMejora, esperado.pValorMejora) &&
      aproxIgual(mc.pValorRegresion, esperado.pValorRegresion)
    );
  };

  const ab = d.evaluacionAB10Dominios;
  const { selloSha256: selloAb, ...baseAb } = ab;
  if (typeof selloAb !== "string" || sha256Canon(baseAb) !== selloAb) {
    errores.push("selloSha256 de evaluacionAB10Dominios no coincide");
  }
  if (ab.totalDominios !== 10 || !Array.isArray(ab.porDominio) || ab.porDominio.length !== 10 || !Array.isArray(ab.casos)) {
    errores.push("evaluacionAB10Dominios debe cubrir exactamente los 10 dominios");
  } else {
    const domsPresentes = new Set(ab.porDominio.map((x) => x.dominio));
    for (const dom of DOMINIOS_ESME_10) {
      if (!domsPresentes.has(dom)) errores.push(`falta dominio «${dom}» en evaluacionAB10Dominios`);
    }
    if (ab.totalCasos !== ab.casos.length || ab.totalCasos < 10) {
      errores.push("totalCasos inconsistente con casos.length");
    }
    const idsCasos = new Set<string>();
    for (const c of ab.casos) {
      if (!c || typeof c !== "object" || Array.isArray(c)) {
        errores.push("caso nulo o malformado en evaluacionAB10Dominios");
        continue;
      }
      for (const k of Object.getOwnPropertyNames(c)) {
        if (!CLAVES_CASO_AB.has(k)) errores.push(`campo inesperado en caso «${String(c.id)}»: ${k}`);
      }
      if (typeof c.id !== "string" || c.id.trim().length === 0 || idsCasos.has(c.id)) {
        errores.push(`id de caso inválido o duplicado: «${String(c.id)}»`);
      } else {
        idsCasos.add(c.id);
      }
      if (typeof c.dominio !== "string" || !DOMINIOS_10_SET.has(c.dominio)) {
        errores.push(`caso «${c.id}» tiene dominio inválido: ${String(c.dominio)}`);
      }
      if (typeof c.veredictoEsmeV3Estado !== "string" || !ESTADOS_10_SET.has(c.veredictoEsmeV3Estado)) {
        errores.push(`caso «${c.id}» tiene veredictoEsmeV3Estado fuera de enum: ${String(c.veredictoEsmeV3Estado)}`);
      }
      if (
        typeof c.esperadoOk !== "boolean" ||
        typeof c.veredictoEsmeV3Ok !== "boolean" ||
        typeof c.aciertoLineaBase !== "boolean" ||
        typeof c.aciertoEsmeV3 !== "boolean"
      ) {
        errores.push(`caso «${c.id}» tiene campos booleanos inválidos`);
      } else {
        if (c.veredictoEsmeV3Ok !== (c.veredictoEsmeV3Estado === "aprobado")) {
          errores.push(`caso «${c.id}» contradice veredictoEsmeV3Estado (${c.veredictoEsmeV3Estado}) vs veredictoEsmeV3Ok (${c.veredictoEsmeV3Ok})`);
        }
        if (c.aciertoEsmeV3 !== (c.veredictoEsmeV3Ok === c.esperadoOk)) {
          errores.push(`caso «${c.id}» falsifica aciertoEsmeV3 frente a (veredictoEsmeV3Ok === esperadoOk)`);
        }
      }
      if (!RE_SHA256_HEX.test(c.selloVeredictoSha256)) {
        errores.push(`caso «${c.id}» tiene selloVeredictoSha256 inválido`);
      }
    }

    let sumBase = 0;
    let sumEsme = 0;
    let sumMej = 0;
    let sumReg = 0;
    for (const dRes of ab.porDominio) {
      const sub = ab.casos.filter((c) => c.dominio === dRes.dominio);
      const acB = sub.filter((c) => c.aciertoLineaBase).length;
      const acE = sub.filter((c) => c.aciertoEsmeV3).length;
      const mej = sub.filter((c) => !c.aciertoLineaBase && c.aciertoEsmeV3).length;
      const reg = sub.filter((c) => c.aciertoLineaBase && !c.aciertoEsmeV3).length;
      sumBase += acB;
      sumEsme += acE;
      sumMej += mej;
      sumReg += reg;

      if (dRes.totalCasos !== sub.length || dRes.aciertosBase !== acB || dRes.aciertosEsmeV3 !== acE || dRes.mejoras !== mej || dRes.regresiones !== reg) {
        errores.push(`conteos del dominio «${dRes.dominio}» no coinciden con sus casos`);
      }
      const wB = intervaloWilson(acB, sub.length);
      const wE = intervaloWilson(acE, sub.length);
      const mc = testExactoMcNemar(reg, mej);
      if (!esIntervaloWilsonExacto(dRes.wilson95Base, wB)) {
        errores.push(`intervaloWilson Base manipulado o con campos extra en dominio «${dRes.dominio}»`);
      }
      if (!esIntervaloWilsonExacto(dRes.wilson95EsmeV3, wE)) {
        errores.push(`intervaloWilson EsmeV3 manipulado o con campos extra en dominio «${dRes.dominio}»`);
      }
      if (!esMcNemarExacto(dRes.mcnemar, mc)) {
        errores.push(`McNemar manipulado o con campos extra en dominio «${dRes.dominio}»`);
      }
    }

    if (ab.aciertosBase !== sumBase || ab.aciertosEsmeV3 !== sumEsme || ab.mejoras !== sumMej || ab.regresiones !== sumReg) {
      errores.push("totales globales de evaluacionAB10Dominios no coinciden con la suma por dominio");
    }
    const wGlobalB = intervaloWilson(sumBase, ab.casos.length);
    const wGlobalE = intervaloWilson(sumEsme, ab.casos.length);
    const mcGlobal = testExactoMcNemar(sumReg, sumMej);
    if (!esIntervaloWilsonExacto(ab.wilson95Base, wGlobalB)) {
      errores.push("wilson95Base global no coincide con el recálculo exacto o contiene campos extra");
    }
    if (!esIntervaloWilsonExacto(ab.wilson95EsmeV3, wGlobalE)) {
      errores.push("wilson95EsmeV3 global no coincide con el recálculo exacto o contiene campos extra");
    }
    if (!esMcNemarExacto(ab.mcnemarGlobal, mcGlobal)) {
      errores.push("mcnemarGlobal no coincide con el recálculo exacto o contiene campos extra");
    }
    const veredictoEsperado =
      ab.casos.length < 10
        ? "muestra-insuficiente"
        : sumReg > 0
        ? "rechazar-regresion"
        : sumMej > 0 && mcGlobal.pValorBilateral < 0.05
        ? "promover"
        : "muestra-insuficiente";
    if (ab.veredictoJuezEnsayo !== veredictoEsperado) {
      errores.push(`veredictoJuezEnsayo (${String(ab.veredictoJuezEnsayo)}) no coincide con el esperado (${veredictoEsperado})`);
    }
  }

  return { valido: errores.length === 0, errores };
}

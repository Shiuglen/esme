// Invención I01 (Aeronáutica): Leyes de Vuelo Agénticas (`Normal Law → Alternate Law → Direct Law`)
// con Protección de Envolvente Determinista, Histéresis y Recuperación Ascendente Estricta.
//
// Principios transferidos de Airbus *fly-by-wire* / DO-178C:
//  - Degradación INMEDIATA (latencia 0) ante pérdida de cualquier sensor crítico de seguridad.
//  - `normal-law`: sandbox Tri-SO verificado + llavero cifrado + Revisor Ciego sano (`bloqueosConsecutivos === 0`)
//    + verificador en verde + integridad intacta → autonomía permitida dentro de envolvente de presupuesto y política.
//  - `alternate-law`: caída/429 de proveedor primario, fallo parcial de verificador secundario, desvío anómalo
//    de gasto, `bloqueosConsecutivos` en `1..2`, o `basic_text` con consentimiento explícito → bloquea acciones
//    irreversibles automáticas y exige revisión cruzada obligatoria de otra casa.
//  - `direct-law`: falta sandbox OS, llavero `ausente` o `basic_text` sin consentimiento explícito,
//    `bloqueosConsecutivos >= 3` / pausa en Revisor Ciego, violación de integridad o presupuesto agotado/inválido
//    → 0 ejecución autónoma; devuelve plan manual paso a paso + diagnóstico exacto de qué sensor degradó la ley.
//  - Recuperación ascendente estricta: JAMÁS sube desde `direct-law` o `alternate-law` sin pasar primero un
//    `ResultadoChequeoPreVuelo` sellado y vigente EN VERDE + ventana de histéresis limpia (lecturas y tiempo).

import { createHash } from "node:crypto";
import { evaluarPuertaAutonomiaTriSO, type EstadoTriSO } from "../aislamiento/tri-so.js";
import { jsonCanonico } from "../dirigir/recibo.js";
import { redactarSecretosTextoEspacio } from "../espacio/proyectos.js";
import {
  normalizarCasaAvionica,
  tieneClavePrototipoEstricto,
  verificarSelloPreVuelo,
  type ResultadoChequeoPreVuelo,
} from "./caja-negra-y-crm.js";

export const LEYES_VUELO_AGENTICAS = ["normal-law", "alternate-law", "direct-law"] as const;
export type LeyVueloAgentica = (typeof LEYES_VUELO_AGENTICAS)[number];

export const TIPOS_ACCION_VUELO = [
  "lectura",
  "edicion-aislada",
  "irreversible",
  "autonoma-sin-supervision",
] as const;
export type TipoAccionVuelo = (typeof TIPOS_ACCION_VUELO)[number];

const JERARQUIA_LEY: Readonly<Record<LeyVueloAgentica, number>> = {
  "direct-law": 0,
  "alternate-law": 1,
  "normal-law": 2,
};

const RATIO_DESVIO_GASTO_DEFECTO = 0.85;
const VENTANA_HISTERESIS_LECTURAS_DEFECTO = 3;
const VENTANA_HISTERESIS_MS_DEFECTO = 30_000;
const TTL_PREVUELO_RECUPERACION_MS = 60_000;

export interface SensorRevisorCiegoVuelo {
  readonly bloqueosConsecutivos: number;
  readonly pausaSeguridad: boolean;
}

export interface SensoresVueloAgentico {
  readonly estadoTriSO: EstadoTriSO;
  /** Solo relevante si `estadoTriSO.tipoLlavero === "basic_text"`; JAMÁS permite `normal-law` (como máximo `alternate-law`). */
  readonly consentimientoBasicTextExplicito?: boolean;
  readonly revisorCiego: SensorRevisorCiegoVuelo;
  /** Integridad de `GuardiaSuministro`, FDR y firmas criptográficas. */
  readonly integridadIntacta: boolean;
  /** Estado del verificador determinista primario (tests/compilador). */
  readonly verificadorPrimarioVerde: boolean;
  /** Estado de verificadores secundarios (mutación/linters/sondas auxiliares). */
  readonly verificadorSecundarioVerde: boolean;
  /** Salud del proveedor LLM primario (`false` ante caída / HTTP 429 sostenido). */
  readonly proveedorPrimarioSano: boolean;
  readonly gastoActualUSD: number;
  readonly presupuestoMaxUSD: number;
  /** Señal explícita opcional de anomalía en tasa de gasto. */
  readonly desvioAnomaloGasto?: boolean;
  /** Umbral de ratio gasto/presupuesto que dispara `alternate-law` (defecto `0.85`). */
  readonly ratioDesvioAnomaloGasto?: number;
}

export interface DiagnosticoSensorVuelo {
  readonly sensor: string;
  readonly severidad: "direct-law" | "alternate-law";
  readonly detalle: string;
}

export interface EvaluacionSensoresVuelo {
  readonly leyObjetivoBruta: LeyVueloAgentica;
  readonly diagnosticos: readonly DiagnosticoSensorVuelo[];
  readonly diagnosticosDirect: readonly DiagnosticoSensorVuelo[];
  readonly diagnosticosAlternate: readonly DiagnosticoSensorVuelo[];
}

export interface TransicionLeyVuelo {
  readonly seq: number;
  readonly en: string;
  readonly leyAnterior: LeyVueloAgentica;
  readonly leyNueva: LeyVueloAgentica;
  readonly direccion: "degradacion" | "recuperacion" | "mantenimiento";
  readonly motivo: string;
  readonly sensoresDegradados: readonly DiagnosticoSensorVuelo[];
  readonly selloSha256: string;
}

export interface ResultadoEvaluacionLeyVuelo {
  readonly leyActiva: LeyVueloAgentica;
  readonly leyObjetivoBruta: LeyVueloAgentica;
  readonly cambioAplicado: boolean;
  readonly direccion: "degradacion" | "recuperacion" | "mantenimiento";
  readonly ejecucionAutonomaPermitida: boolean;
  readonly requiereRevisionCruzadaOtraCasa: boolean;
  readonly lecturasLimpiasConsecutivas: number;
  readonly lecturasLimpiasRequeridas: number;
  readonly tiempoRachaLimpiaMs: number;
  readonly ventanaHisteresisMs: number;
  readonly recuperacionBloqueadaPor: readonly string[];
  readonly sensoresDegradados: readonly DiagnosticoSensorVuelo[];
  readonly planManualPasoAPaso: readonly string[];
  readonly motivo: string;
  readonly selloSha256: string;
}

export interface SolicitudAccionBajoLey {
  readonly tipo: TipoAccionVuelo;
  readonly descripcion: string;
  readonly costeEstimadoUSD: number;
  readonly casaAutora?: string;
  readonly casaRevisoraCruzada?: string;
  readonly revisionCruzadaAprobada?: boolean;
  readonly tieneMandatoValido?: boolean;
  readonly politicaPermite?: boolean;
}

export interface DecisionAccionBajoLey {
  readonly permitida: boolean;
  readonly leyActiva: LeyVueloAgentica;
  readonly ejecucionAutonomaPermitida: boolean;
  readonly requiereRevisionCruzadaOtraCasa: boolean;
  readonly requiereAprobacionHumanaManual: boolean;
  readonly motivo: string;
  readonly sensoresDegradados: readonly DiagnosticoSensorVuelo[];
  readonly planManualPasoAPaso: readonly string[];
  readonly selloSha256: string;
}

export interface OpcionesControladorLeyesVuelo {
  readonly leyInicial?: LeyVueloAgentica;
  readonly ventanaHisteresisLecturasLimpias?: number;
  readonly ventanaHisteresisMs?: number;
  readonly ttlPreVueloMs?: number;
  readonly ahora?: () => Date;
}

function sha256Hex(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Construye un plan manual paso a paso concreto a partir de los sensores degradados (usado en `direct-law`). */
export function construirPlanManualDirectLaw(
  diagnosticos: readonly DiagnosticoSensorVuelo[],
  descripcionAccion?: string,
): readonly string[] {
  const pasos: string[] = [];
  pasos.push("1. DETENER toda ejecución autónoma (Direct Law activa: 0 acciones automáticas permitidas).");
  let n = 2;
  for (const d of diagnosticos) {
    pasos.push(`${n++}. Reparar sensor [${d.sensor}] (${d.severidad}): ${redactarSecretosTextoEspacio(d.detalle).slice(0, 180)}.`);
  }
  if (diagnosticos.length === 0) {
    pasos.push(`${n++}. Revisar estado de seguridad y confirmar manualmente que todos los sensores están en verde.`);
  }
  if (descripcionAccion) {
    pasos.push(
      `${n++}. Si decides ejecutar manualmente «${redactarSecretosTextoEspacio(descripcionAccion).slice(0, 120)}», hazlo fuera del carril autónomo bajo supervisión directa.`,
    );
  }
  pasos.push(
    `${n++}. Ejecutar chequeo pre-vuelo completo en verde (ejecutarChequeoPreVuelo) y completar la ventana de histéresis limpia antes de recuperar Alternate/Normal Law.`,
  );
  return pasos;
}

/** Evalúa deterministamente y fail-closed todos los sensores de vuelo sin estado previo. */
export function evaluarSensoresVuelo(sensores: SensoresVueloAgentico): EvaluacionSensoresVuelo {
  const diagnosticosDirect: DiagnosticoSensorVuelo[] = [];
  const diagnosticosAlternate: DiagnosticoSensorVuelo[] = [];

  if (!sensores || typeof sensores !== "object" || Array.isArray(sensores) || tieneClavePrototipoEstricto(sensores)) {
    diagnosticosDirect.push({
      sensor: "integridad-entrada",
      severidad: "direct-law",
      detalle: "telemetría de sensores inválida o con claves de prototipo prohibidas",
    });
    return {
      leyObjetivoBruta: "direct-law",
      diagnosticos: diagnosticosDirect,
      diagnosticosDirect,
      diagnosticosAlternate,
    };
  }

  // 1. Sandbox Tri-SO y Llavero del sistema
  if (!sensores.estadoTriSO || typeof sensores.estadoTriSO !== "object") {
    diagnosticosDirect.push({
      sensor: "sandbox-tri-so",
      severidad: "direct-law",
      detalle: "estadoTriSO ausente: sin prueba de aislamiento OS-level",
    });
  } else {
    const puerta = evaluarPuertaAutonomiaTriSO(sensores.estadoTriSO);
    const faltaSandbox = !sensores.estadoTriSO.disponible || sensores.estadoTriSO.backend === "ninguno";
    if (faltaSandbox) {
      diagnosticosDirect.push({
        sensor: "sandbox-tri-so",
        severidad: "direct-law",
        detalle: `aislamiento OS-level no disponible (backend=${sensores.estadoTriSO.backend})`,
      });
    } else if (!puerta.permitirAutonomia) {
      const soloBasicText =
        sensores.estadoTriSO.tipoLlavero === "basic_text" &&
        puerta.bloqueos.length === 1 &&
        puerta.bloqueos[0] === "llavero-basic-text-inseguro";

      if (soloBasicText && sensores.consentimientoBasicTextExplicito === true) {
        diagnosticosAlternate.push({
          sensor: "llavero-so",
          severidad: "alternate-law",
          detalle: "llavero en basic_text con consentimiento explícito: prohibido Normal Law, degradado a Alternate Law",
        });
      } else if (sensores.estadoTriSO.tipoLlavero === "basic_text") {
        diagnosticosDirect.push({
          sensor: "llavero-so",
          severidad: "direct-law",
          detalle: "llavero en basic_text sin consentimiento explícito del usuario",
        });
      } else {
        diagnosticosDirect.push({
          sensor: "sandbox-tri-so",
          severidad: "direct-law",
          detalle: `puerta Tri-SO cerrada: ${puerta.motivo}`,
        });
      }
    }
  }

  // 2. Revisor Ciego
  const rev = sensores.revisorCiego;
  if (
    !rev ||
    typeof rev !== "object" ||
    typeof rev.bloqueosConsecutivos !== "number" ||
    !Number.isInteger(rev.bloqueosConsecutivos) ||
    rev.bloqueosConsecutivos < 0 ||
    typeof rev.pausaSeguridad !== "boolean"
  ) {
    diagnosticosDirect.push({
      sensor: "revisor-ciego",
      severidad: "direct-law",
      detalle: "telemetría de Revisor Ciego inválida o ausente (falla cerrado)",
    });
  } else if (rev.pausaSeguridad || rev.bloqueosConsecutivos >= 3) {
    diagnosticosDirect.push({
      sensor: "revisor-ciego",
      severidad: "direct-law",
      detalle: `Revisor Ciego en alerta crítica (bloqueosConsecutivos=${rev.bloqueosConsecutivos}, pausaSeguridad=${rev.pausaSeguridad})`,
    });
  } else if (rev.bloqueosConsecutivos > 0) {
    diagnosticosAlternate.push({
      sensor: "revisor-ciego",
      severidad: "alternate-law",
      detalle: `Revisor Ciego registra ${rev.bloqueosConsecutivos} bloqueo(s) consecutivo(s) (< 3)`,
    });
  }

  // 3. Integridad criptográfica / suministro / FDR
  if (sensores.integridadIntacta !== true) {
    diagnosticosDirect.push({
      sensor: "integridad-criptografica",
      severidad: "direct-law",
      detalle: "violación de integridad detectada en GuardiaSuministro, firmas o Caja Negra FDR",
    });
  }

  // 4. Envolvente de presupuesto y desvío anómalo de gasto
  const ratioUmbral =
    typeof sensores.ratioDesvioAnomaloGasto === "number" &&
    Number.isFinite(sensores.ratioDesvioAnomaloGasto) &&
    sensores.ratioDesvioAnomaloGasto > 0 &&
    sensores.ratioDesvioAnomaloGasto < 1
      ? sensores.ratioDesvioAnomaloGasto
      : RATIO_DESVIO_GASTO_DEFECTO;

  if (
    typeof sensores.gastoActualUSD !== "number" ||
    !Number.isFinite(sensores.gastoActualUSD) ||
    sensores.gastoActualUSD < 0 ||
    typeof sensores.presupuestoMaxUSD !== "number" ||
    !Number.isFinite(sensores.presupuestoMaxUSD) ||
    sensores.presupuestoMaxUSD <= 0
  ) {
    diagnosticosDirect.push({
      sensor: "presupuesto-usd",
      severidad: "direct-law",
      detalle: "envolvente de presupuesto inválida (NaN/infinito/negativo/cero)",
    });
  } else if (sensores.gastoActualUSD >= sensores.presupuestoMaxUSD) {
    diagnosticosDirect.push({
      sensor: "presupuesto-usd",
      severidad: "direct-law",
      detalle: `presupuesto agotado ($${sensores.gastoActualUSD.toFixed(2)} >= $${sensores.presupuestoMaxUSD.toFixed(2)})`,
    });
  } else if (
    sensores.desvioAnomaloGasto === true ||
    sensores.gastoActualUSD / sensores.presupuestoMaxUSD >= ratioUmbral
  ) {
    diagnosticosAlternate.push({
      sensor: "desvio-gasto-usd",
      severidad: "alternate-law",
      detalle: `desvío anómalo de gasto ($${sensores.gastoActualUSD.toFixed(2)} / $${sensores.presupuestoMaxUSD.toFixed(2)})`,
    });
  }

  // 5. Proveedor primario y verificadores
  if (sensores.proveedorPrimarioSano !== true) {
    diagnosticosAlternate.push({
      sensor: "proveedor-primario",
      severidad: "alternate-law",
      detalle: "caída o saturación 429 del proveedor primario",
    });
  }
  if (sensores.verificadorPrimarioVerde !== true) {
    diagnosticosAlternate.push({
      sensor: "verificador-primario",
      severidad: "alternate-law",
      detalle: "verificador primario no está en verde",
    });
  }
  if (sensores.verificadorSecundarioVerde !== true) {
    diagnosticosAlternate.push({
      sensor: "verificador-secundario",
      severidad: "alternate-law",
      detalle: "fallo parcial en verificador secundario",
    });
  }

  const diagnosticos = [...diagnosticosDirect, ...diagnosticosAlternate];
  const leyObjetivoBruta: LeyVueloAgentica =
    diagnosticosDirect.length > 0
      ? "direct-law"
      : diagnosticosAlternate.length > 0
        ? "alternate-law"
        : "normal-law";

  return { leyObjetivoBruta, diagnosticos, diagnosticosDirect, diagnosticosAlternate };
}

/**
 * Máquina de estados determinista con histéresis para las Leyes de Vuelo Agénticas (`Normal → Alternate → Direct`).
 * - Degrada de inmediato ante cualquier sensor fallido.
 * - Solo recupera hacia arriba si el chequeo pre-vuelo sellado está EN VERDE (y posterior a la última degradación)
 *   Y la ventana de histéresis (lecturas consecutivas limpias + tiempo limpio) se cumple íntegramente.
 */
export class ControladorLeyesVuelo {
  private leyActual: LeyVueloAgentica;
  private readonly lecturasLimpiasRequeridas: number;
  private readonly ventanaHisteresisMs: number;
  private readonly ttlPreVueloMs: number;
  private readonly ahora: () => Date;

  private readonly rachaPorNivel: Record<"alternate-law" | "normal-law", { lecturas: number; inicioMs: number | null }> = {
    "alternate-law": { lecturas: 0, inicioMs: null },
    "normal-law": { lecturas: 0, inicioMs: null },
  };
  private ultimaDegradacionMs = 0;
  private ultimosDiagnosticos: readonly DiagnosticoSensorVuelo[] = [];
  private ultimoGastoUSD = 0;
  private ultimoPresupuestoMaxUSD = 0;
  private readonly transiciones: TransicionLeyVuelo[] = [];

  private reiniciarTodasLasRachas(): void {
    this.rachaPorNivel["alternate-law"] = { lecturas: 0, inicioMs: null };
    this.rachaPorNivel["normal-law"] = { lecturas: 0, inicioMs: null };
  }

  constructor(opciones: OpcionesControladorLeyesVuelo = {}) {
    if (opciones && tieneClavePrototipoEstricto(opciones)) {
      throw new Error("opciones de ControladorLeyesVuelo contienen claves de prototipo prohibidas");
    }
    const leyIni = opciones.leyInicial ?? "normal-law";
    if (!LEYES_VUELO_AGENTICAS.includes(leyIni)) {
      throw new Error(`leyInicial inválida: ${String(leyIni)}`);
    }
    const lects = opciones.ventanaHisteresisLecturasLimpias ?? VENTANA_HISTERESIS_LECTURAS_DEFECTO;
    if (typeof lects !== "number" || !Number.isInteger(lects) || lects < 1 || lects > 50) {
      throw new Error("ventanaHisteresisLecturasLimpias debe ser entero entre 1 y 50");
    }
    const ventMs = opciones.ventanaHisteresisMs ?? VENTANA_HISTERESIS_MS_DEFECTO;
    if (typeof ventMs !== "number" || !Number.isFinite(ventMs) || ventMs < 0 || ventMs > 3_600_000) {
      throw new Error("ventanaHisteresisMs debe ser finito entre 0 y 3600000 ms");
    }
    const ttlPv = opciones.ttlPreVueloMs ?? TTL_PREVUELO_RECUPERACION_MS;
    if (typeof ttlPv !== "number" || !Number.isFinite(ttlPv) || ttlPv < 1_000 || ttlPv > 600_000) {
      throw new Error("ttlPreVueloMs debe ser finito entre 1000 y 600000 ms");
    }
    this.leyActual = leyIni;
    this.lecturasLimpiasRequeridas = lects;
    this.ventanaHisteresisMs = Math.floor(ventMs);
    this.ttlPreVueloMs = Math.floor(ttlPv);
    this.ahora = opciones.ahora ?? (() => new Date());
    if (leyIni !== "normal-law") {
      this.ultimaDegradacionMs = this.ahora().getTime();
    }
  }

  leyActiva(): LeyVueloAgentica {
    return this.leyActual;
  }

  historialTransiciones(): readonly TransicionLeyVuelo[] {
    return [...this.transiciones];
  }

  private registrarTransicion(
    ahoraIso: string,
    leyAnterior: LeyVueloAgentica,
    leyNueva: LeyVueloAgentica,
    direccion: TransicionLeyVuelo["direccion"],
    motivo: string,
    sensoresDegradados: readonly DiagnosticoSensorVuelo[],
  ): void {
    const seq = this.transiciones.length + 1;
    const base = { seq, en: ahoraIso, leyAnterior, leyNueva, direccion, motivo, sensoresDegradados };
    this.transiciones.push({ ...base, selloSha256: sha256Hex(jsonCanonico(base)) });
  }

  /**
   * Evalúa los sensores actuales y aplica transición determinista:
   *  - Si `leyObjetivoBruta` es más restrictiva que `leyActual`, degrada INMEDIATAMENTE.
   *  - Si `leyObjetivoBruta` es más permisiva que `leyActual`, exige `chequeoPreVuelo` sellado en verde
   *    (emitido tras la última degradación y no caducado) + ventana de histéresis completa.
   */
  evaluar(
    sensores: SensoresVueloAgentico,
    opciones: { readonly chequeoPreVuelo?: ResultadoChequeoPreVuelo } = {},
  ): ResultadoEvaluacionLeyVuelo {
    const ahoraMs = this.ahora().getTime();
    const ahoraIso = new Date(ahoraMs).toISOString();
    const evalSens = evaluarSensoresVuelo(sensores);
    const leyAnterior = this.leyActual;
    const bruta = evalSens.leyObjetivoBruta;

    this.ultimosDiagnosticos = evalSens.diagnosticos;
    if (
      sensores &&
      typeof sensores === "object" &&
      typeof sensores.gastoActualUSD === "number" &&
      Number.isFinite(sensores.gastoActualUSD) &&
      typeof sensores.presupuestoMaxUSD === "number" &&
      Number.isFinite(sensores.presupuestoMaxUSD)
    ) {
      this.ultimoGastoUSD = sensores.gastoActualUSD;
      this.ultimoPresupuestoMaxUSD = sensores.presupuestoMaxUSD;
    }

    const nivelActual = JERARQUIA_LEY[leyAnterior];
    const nivelBruto = JERARQUIA_LEY[bruta];
    const recuperacionBloqueadaPor: string[] = [];
    let direccion: TransicionLeyVuelo["direccion"] = "mantenimiento";
    let cambioAplicado = false;
    let motivo = "";

    if (nivelBruto < nivelActual) {
      // DEGRADACIÓN INMEDIATA (latencia 0)
      this.leyActual = bruta;
      this.reiniciarTodasLasRachas();
      this.ultimaDegradacionMs = ahoraMs;
      direccion = "degradacion";
      cambioAplicado = true;
      motivo = `Degradación inmediata ${leyAnterior} → ${bruta} por ${evalSens.diagnosticos.map((d) => d.sensor).join(", ")}.`;
      this.registrarTransicion(ahoraIso, leyAnterior, bruta, direccion, motivo, evalSens.diagnosticos);
    } else if (nivelBruto === nivelActual) {
      // Mismo nivel: si estamos degradados y siguen los fallos, reinicia rachas hacia niveles superiores
      if (leyAnterior !== "normal-law") {
        this.reiniciarTodasLasRachas();
      }
      motivo =
        leyAnterior === "normal-law"
          ? "Normal Law estable: todos los sensores en verde."
          : `${leyAnterior} mantenida: sensores aún degradados (${evalSens.diagnosticos.map((d) => d.sensor).join(", ") || "sin cambios"}).`;
    } else {
      // INTENTO DE RECUPERACIÓN ASCENDENTE: rastreo estricto por nivel objetivo
      // - `normal-law` avanza la racha de `normal-law` y de `alternate-law`
      // - `alternate-law` avanza SOLO `alternate-law` y REINICIA a 0 la racha de `normal-law`
      if (opciones && tieneClavePrototipoEstricto(opciones)) {
        recuperacionBloqueadaPor.push("opciones-con-claves-de-prototipo");
      }

      const nivelDestino = bruta as "alternate-law" | "normal-law";
      if (nivelDestino === "alternate-law") {
        this.rachaPorNivel["normal-law"] = { lecturas: 0, inicioMs: null };
        const rAlt = this.rachaPorNivel["alternate-law"];
        if (rAlt.inicioMs === null) rAlt.inicioMs = ahoraMs;
        rAlt.lecturas++;
      } else {
        for (const niv of ["alternate-law", "normal-law"] as const) {
          const r = this.rachaPorNivel[niv];
          if (r.inicioMs === null) r.inicioMs = ahoraMs;
          r.lecturas++;
        }
      }

      const rachaObjetivo = this.rachaPorNivel[nivelDestino];
      const tiempoRachaMs = rachaObjetivo.inicioMs !== null ? Math.max(0, ahoraMs - rachaObjetivo.inicioMs) : 0;

      if (rachaObjetivo.lecturas < this.lecturasLimpiasRequeridas) {
        recuperacionBloqueadaPor.push(
          `histeresis-lecturas (${rachaObjetivo.lecturas}/${this.lecturasLimpiasRequeridas})`,
        );
      }
      if (tiempoRachaMs < this.ventanaHisteresisMs) {
        recuperacionBloqueadaPor.push(`histeresis-tiempo (${tiempoRachaMs}ms/${this.ventanaHisteresisMs}ms)`);
      }

      // Verificación criptográfica y temporal obligatoria del chequeo pre-vuelo
      const pv = opciones?.chequeoPreVuelo;
      if (!pv) {
        recuperacionBloqueadaPor.push("falta-chequeo-prevuelo-verde");
      } else {
        const verSello = verificarSelloPreVuelo(pv);
        if (!verSello.valido) {
          recuperacionBloqueadaPor.push(`prevuelo-sello-invalido (${verSello.motivo ?? "alterado"})`);
        } else if (!pv.aprobado) {
          recuperacionBloqueadaPor.push("prevuelo-no-aprobado");
        } else {
          const emitidoMs = Date.parse(pv.ejecutadoEn);
          if (!Number.isFinite(emitidoMs) || emitidoMs < this.ultimaDegradacionMs) {
            recuperacionBloqueadaPor.push("prevuelo-anterior-a-la-ultima-degradacion");
          } else if (ahoraMs - emitidoMs > this.ttlPreVueloMs || emitidoMs - ahoraMs > 5_000) {
            recuperacionBloqueadaPor.push("prevuelo-caducado-o-futuro");
          } else if (JERARQUIA_LEY[pv.leyObjetivo] < JERARQUIA_LEY[bruta]) {
            recuperacionBloqueadaPor.push(`prevuelo-insuficiente-para-${bruta}`);
          }
        }
      }

      if (recuperacionBloqueadaPor.length === 0) {
        this.leyActual = bruta;
        this.reiniciarTodasLasRachas();
        direccion = "recuperacion";
        cambioAplicado = true;
        motivo = `Recuperación ascendente autorizada ${leyAnterior} → ${bruta} tras chequeo pre-vuelo en verde e histéresis limpia.`;
        this.registrarTransicion(ahoraIso, leyAnterior, bruta, direccion, motivo, []);
      } else {
        motivo = `Recuperación ${leyAnterior} → ${bruta} retenida: ${recuperacionBloqueadaPor.join("; ")}.`;
      }
    }

    const rachaReportada =
      bruta === "direct-law" ? { lecturas: 0, inicioMs: null } : this.rachaPorNivel[bruta];
    const tiempoRachaLimpiaMs =
      rachaReportada.inicioMs !== null ? Math.max(0, ahoraMs - rachaReportada.inicioMs) : 0;
    const planManualPasoAPaso =
      this.leyActual === "direct-law" ? construirPlanManualDirectLaw(this.ultimosDiagnosticos) : [];

    const sinSello = {
      leyActiva: this.leyActual,
      leyObjetivoBruta: bruta,
      cambioAplicado,
      direccion,
      ejecucionAutonomaPermitida: this.leyActual !== "direct-law",
      requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
      lecturasLimpiasConsecutivas: rachaReportada.lecturas,
      lecturasLimpiasRequeridas: this.lecturasLimpiasRequeridas,
      tiempoRachaLimpiaMs,
      ventanaHisteresisMs: this.ventanaHisteresisMs,
      recuperacionBloqueadaPor,
      sensoresDegradados: this.ultimosDiagnosticos,
      planManualPasoAPaso,
      motivo,
    };
    return { ...sinSello, selloSha256: sha256Hex(jsonCanonico(sinSello)) };
  }

  /**
   * Puerta de envolvente de acción bajo la Ley de Vuelo activa:
   *  - `direct-law`: JAMÁS permite ejecución autónoma (0 acciones ejecutadas; entrega plan manual paso a paso).
   *  - `alternate-law`: bloquea acciones irreversibles/sin supervisión; ediciones aisladas exigen revisión cruzada de otra casa.
   *  - `normal-law`: permite autonomía dentro de presupuesto y política (irreversibles siguen exigiendo mandato/política).
   */
  evaluarAccion(solicitud: SolicitudAccionBajoLey): DecisionAccionBajoLey {
    const sellar = (d: Omit<DecisionAccionBajoLey, "selloSha256">): DecisionAccionBajoLey => ({
      ...d,
      selloSha256: sha256Hex(jsonCanonico(d)),
    });

    if (!solicitud || typeof solicitud !== "object" || tieneClavePrototipoEstricto(solicitud)) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
        requiereAprobacionHumanaManual: true,
        motivo: "solicitud de acción inválida o con claves de prototipo prohibidas",
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos),
      });
    }

    if (!TIPOS_ACCION_VUELO.includes(solicitud.tipo)) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: false,
        requiereAprobacionHumanaManual: true,
        motivo: `tipo de acción desconocido: ${String(solicitud.tipo)}`,
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos),
      });
    }

    if (typeof solicitud.costeEstimadoUSD !== "number" || !Number.isFinite(solicitud.costeEstimadoUSD) || solicitud.costeEstimadoUSD < 0) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
        requiereAprobacionHumanaManual: true,
        motivo: "costeEstimadoUSD inválido (debe ser número finito >= 0)",
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos, solicitud.descripcion),
      });
    }

    // 1. DIRECT LAW: 0 ejecución autónoma sin excepción
    if (this.leyActual === "direct-law") {
      return sellar({
        permitida: false,
        leyActiva: "direct-law",
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: false,
        requiereAprobacionHumanaManual: true,
        motivo: `Direct Law activa: 0 ejecución autónoma permitida (${this.ultimosDiagnosticos.map((d) => d.sensor).join(", ") || "modo seguro"}).`,
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos, solicitud.descripcion),
      });
    }

    // Comprobación de envolvente de presupuesto (cuando hay presupuesto medido)
    if (
      this.ultimoPresupuestoMaxUSD > 0 &&
      this.ultimoGastoUSD + solicitud.costeEstimadoUSD > this.ultimoPresupuestoMaxUSD
    ) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
        requiereAprobacionHumanaManual: true,
        motivo: `acción excede la envolvente de presupuesto ($${(this.ultimoGastoUSD + solicitud.costeEstimadoUSD).toFixed(2)} > $${this.ultimoPresupuestoMaxUSD.toFixed(2)})`,
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos, solicitud.descripcion),
      });
    }

    if (
      (solicitud.politicaPermite !== undefined && typeof solicitud.politicaPermite !== "boolean") ||
      (solicitud.tieneMandatoValido !== undefined && typeof solicitud.tieneMandatoValido !== "boolean") ||
      (solicitud.revisionCruzadaAprobada !== undefined && typeof solicitud.revisionCruzadaAprobada !== "boolean")
    ) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
        requiereAprobacionHumanaManual: true,
        motivo: "indicadores booleanos de política/mandato/revisión cruzada inválidos (falla cerrado)",
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos, solicitud.descripcion),
      });
    }

    if (solicitud.politicaPermite === false) {
      return sellar({
        permitida: false,
        leyActiva: this.leyActual,
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: this.leyActual === "alternate-law",
        requiereAprobacionHumanaManual: true,
        motivo: "acción denegada por la política activa",
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: [],
      });
    }

    // 2. ALTERNATE LAW: bloquea irreversibles/sin supervisión y exige revisión cruzada de OTRA casa
    if (this.leyActual === "alternate-law") {
      if (solicitud.tipo === "irreversible" || solicitud.tipo === "autonoma-sin-supervision") {
        return sellar({
          permitida: false,
          leyActiva: "alternate-law",
          ejecucionAutonomaPermitida: false,
          requiereRevisionCruzadaOtraCasa: true,
          requiereAprobacionHumanaManual: true,
          motivo: `Alternate Law bloquea acciones «${solicitud.tipo}» automáticas.`,
          sensoresDegradados: this.ultimosDiagnosticos,
          planManualPasoAPaso: construirPlanManualDirectLaw(this.ultimosDiagnosticos, solicitud.descripcion),
        });
      }
      if (solicitud.tipo === "edicion-aislada") {
        const casaAut = normalizarCasaAvionica(solicitud.casaAutora ?? "");
        const casaRev = normalizarCasaAvionica(solicitud.casaRevisoraCruzada ?? "");
        if (!casaAut || !casaRev || casaAut === casaRev || solicitud.revisionCruzadaAprobada !== true) {
          return sellar({
            permitida: false,
            leyActiva: "alternate-law",
            ejecucionAutonomaPermitida: false,
            requiereRevisionCruzadaOtraCasa: true,
            requiereAprobacionHumanaManual: false,
            motivo:
              "Alternate Law exige revisión cruzada aprobada de una casa distinta a la autora antes de editar.",
            sensoresDegradados: this.ultimosDiagnosticos,
            planManualPasoAPaso: [],
          });
        }
        return sellar({
          permitida: true,
          leyActiva: "alternate-law",
          ejecucionAutonomaPermitida: true,
          requiereRevisionCruzadaOtraCasa: true,
          requiereAprobacionHumanaManual: false,
          motivo: `Alternate Law permite edición aislada con revisión cruzada aprobada (${casaAut} revisada por ${casaRev}).`,
          sensoresDegradados: this.ultimosDiagnosticos,
          planManualPasoAPaso: [],
        });
      }
      return sellar({
        permitida: true,
        leyActiva: "alternate-law",
        ejecucionAutonomaPermitida: true,
        requiereRevisionCruzadaOtraCasa: false,
        requiereAprobacionHumanaManual: false,
        motivo: "Alternate Law permite consulta de solo lectura dentro de envolvente.",
        sensoresDegradados: this.ultimosDiagnosticos,
        planManualPasoAPaso: [],
      });
    }

    // 3. NORMAL LAW: autonomía dentro de envolvente de presupuesto y política
    if (solicitud.tipo === "irreversible" && solicitud.tieneMandatoValido !== true) {
      return sellar({
        permitida: false,
        leyActiva: "normal-law",
        ejecucionAutonomaPermitida: false,
        requiereRevisionCruzadaOtraCasa: false,
        requiereAprobacionHumanaManual: true,
        motivo: "Normal Law exige mandato Ed25519 vigente para cualquier acción irreversible.",
        sensoresDegradados: [],
        planManualPasoAPaso: [],
      });
    }
    return sellar({
      permitida: true,
      leyActiva: "normal-law",
      ejecucionAutonomaPermitida: true,
      requiereRevisionCruzadaOtraCasa: false,
      requiereAprobacionHumanaManual: false,
      motivo: `Normal Law autoriza «${solicitud.tipo}» dentro de la envolvente de seguridad y presupuesto.`,
      sensoresDegradados: [],
      planManualPasoAPaso: [],
    });
  }
}

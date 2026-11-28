// Arena Multi-Casa en Paralelo: lanza el mismo objetivo simultáneamente a N modelos de casas distintas,
// cada uno en su propia copia aislada (nunca tocando la carpeta real), con presupuesto duro pausable
// (`estado: "pausada-presupuesto"`) y selección determinista con vara objetiva única.
import { randomBytes } from "node:crypto";
import { cp, lstat, mkdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { dirigir, type OpcionesDirigir, type ResultadoDirigir } from "../dirigir/bucle.js";
import { huellaIntegridad, separarMarcasDelMotor } from "../dirigir/integridad.js";
import { verificarRecibo, type ReciboDirigir } from "../dirigir/recibo.js";
import { casaDe, esSinDato, LISTON_DIRIGIR, type Casa, type ClaseObjetivo } from "../dirigir/tipos.js";
import { intervaloWilson } from "../fuerza/index.js";
import { DIRECTORIOS_DEPENDENCIAS } from "../verificacion/detectar.js";
import { verificarSelloGuardian, type SelloGuardian } from "../verificacion/guardian-inmutable.js";
import type { DiarioFlota } from "./diario-flota.js";

export type CandidatoArenaInput = {
  readonly id?: string;
  readonly modelo: string;
  /** Casa explícita; si se omite se deduce de `casaDe(modelo)`. */
  readonly casa?: Casa;
  /** Sobrescrituras por candidato (p. ej. fábrica o llamador específico de cada casa). */
  readonly opcionesDirigir?: Partial<OpcionesDirigir>;
};

export type ResultadoCandidatoCrudo = {
  readonly recibo: ReciboDirigir;
  readonly rutaCopia?: string;
  readonly rutaRecibo?: string;
  readonly carpetaSalida?: string;
  readonly selloGuardian?: SelloGuardian;
  /** Clave HMAC opcional para verificar criptográficamente `selloGuardian` con `verificarSelloGuardian`. */
  readonly claveGuardian?: Buffer | string;
  readonly costeRealUSD?: number;
  readonly duracionMs?: number;
};

export type ContextoCandidatoArena = {
  readonly arenaId: string;
  readonly id: string;
  readonly modelo: string;
  readonly casa: Casa;
  readonly carpeta: string;
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly datosCandidato: string;
  readonly salidaCandidato: string;
  readonly raizTemporalCandidato: string;
  readonly senal: AbortSignal;
};

export type OpcionesArenaMultiCasa = {
  readonly arenaId?: string;
  readonly carpeta: string;
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly archivos?: readonly string[];
  readonly candidatos: readonly CandidatoArenaInput[];
  readonly datos: string;
  readonly salida?: string;
  readonly raizTemporal?: string;
  readonly liston?: number;
  readonly intentos?: number;
  /** Presupuesto duro acumulado en USD; al alcanzarse pausa (`pausada-presupuesto`) sin destruir trabajo hecho. */
  readonly presupuestoMaxUSD?: number;
  /** Límite duro de duración total en ms; al alcanzarse pausa (`pausada-presupuesto`) sin destruir trabajo hecho. */
  readonly duracionMaxMs?: number;
  /** Máximo de candidatos simultáneos (por defecto todos los candidatos en paralelo). */
  readonly paralelo?: number;
  /** Opciones comunes que se pasan a `dirigir()` cuando no se usa `ejecutorCandidato`. */
  readonly opcionesDirigirBase?: Omit<Partial<OpcionesDirigir>, "carpeta" | "objetivo" | "clase" | "modelo" | "datos" | "salida" | "raizTemporal">;
  /** Ejecutor enchufable (por defecto invoca `dirigir()` real en copia aislada propia). */
  readonly ejecutorCandidato?: (ctx: ContextoCandidatoArena) => Promise<ResultadoCandidatoCrudo>;
  /** Reanuda una arena previamente pausada por presupuesto sin repetir candidatos ya completados. */
  readonly reanudarDesde?: ResultadoArena;
  /** Clave HMAC opcional para verificar criptográficamente los sellos de guardián de los candidatos. */
  readonly claveGuardian?: Buffer | string;
  /** Diario opcional donde se registran las transiciones de la arena. */
  readonly diario?: DiarioFlota;
  readonly senal?: AbortSignal;
};

export type MetricasCandidatoArena = {
  readonly reciboValido: boolean;
  readonly carpetaIntacta: boolean;
  readonly pruebasVeredicto: "comprobado" | "no-paso" | "sin-comprobar";
  readonly guardianOk: boolean;
  readonly nivelVeredicto: ReciboDirigir["veredicto"]["nivel"];
  readonly origenFuerza: "fuera-de-muestra" | "en-muestra" | "sin-medir";
  readonly atrapadas: number;
  readonly juzgadas: number;
  readonly porcentajeFuerza: number | null;
  readonly cotaBajaWilson: number;
  readonly lectorEjecutado: boolean;
  readonly lectorOtraCasa: boolean;
  readonly objecionesSinContestar: number;
  readonly costeRealUSD: number | null;
  readonly duracionMs: number;
};

export type EvaluacionCandidatoArena = {
  readonly posicion: number;
  readonly id: string;
  readonly modelo: string;
  readonly casa: Casa;
  readonly estado: "completado" | "error" | "pendiente-presupuesto";
  readonly elegible: boolean;
  readonly motivoResultado: string;
  readonly diferenciaVsGanador?: string;
  readonly metricas?: MetricasCandidatoArena;
  readonly recibo?: ReciboDirigir;
  readonly selloGuardian?: SelloGuardian;
  readonly rutaCopia?: string;
  readonly rutaRecibo?: string;
  readonly carpetaSalida?: string;
  readonly error?: string;
};

export type DecisionPresupuestoArena = {
  readonly opciones: readonly ["continuar-ampliando-presupuesto", "elegir-entre-completados", "cancelar"];
  readonly resumen: string;
  readonly motivo: string;
  readonly costeAcumuladoUSD: number;
  readonly duracionTranscurridaMs: number;
  readonly presupuestoSugeridoUSD?: number;
  readonly duracionSugeridaMs?: number;
};

export type ResultadoArena = {
  readonly arenaId: string;
  readonly estado: "completada" | "pausada-presupuesto" | "sin-ganador";
  readonly carpeta: string;
  readonly objetivo: string;
  readonly clase: ClaseObjetivo;
  readonly carpetaRealIntacta: boolean;
  readonly cambiosCarpetaReal: readonly string[];
  readonly ganador: EvaluacionCandidatoArena | null;
  readonly clasificacion: readonly EvaluacionCandidatoArena[];
  readonly pendientes: readonly { readonly id: string; readonly modelo: string; readonly casa: Casa }[];
  readonly costeTotalUSD: number;
  readonly duracionTotalMs: number;
  readonly decisionPresupuesto?: DecisionPresupuestoArena;
};

export class ErrorArenaFlota extends Error {
  constructor(
    mensaje: string,
    readonly codigo: "CONFIG_INVALIDA" | "MISMA_CASA" | "PRESUPUESTO_INVALIDO" | "SIN_FABRICA",
  ) {
    super(mensaje);
    this.name = "ErrorArenaFlota";
  }
}

const cmpLex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sanitizarId = (s: string): string => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "cand";
const NO_COPIAR_BASE = new Set<string>([".git", "node_modules", ...DIRECTORIOS_DEPENDENCIAS]);

/**
 * Crea una instantánea base aislada de `carpetaReal` para cada candidato en paralelo (sin `.git`, con
 * dependencias enlazadas en solo lectura). Así N corridas paralelas de `dirigir()` jamás compiten por
 * `carpetaReal/.git` ni generan falsos positivos de integridad cruzados entre worktrees concurrentes.
 */
async function prepararBaseCandidato(carpetaReal: string, destino: string): Promise<void> {
  const real = await realpath(carpetaReal);
  await rm(destino, { recursive: true, force: true });
  await mkdir(path.dirname(destino), { recursive: true });
  await cp(real, destino, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (origen) => origen === real || !NO_COPIAR_BASE.has(path.basename(origen)),
  });
  for (const dep of DIRECTORIOS_DEPENDENCIAS) {
    const srcDep = path.join(real, dep);
    if (!(await lstat(srcDep).then(() => true, () => false))) continue;
    await rm(path.join(destino, dep), { recursive: true, force: true });
    await symlink(await realpath(srcDep), path.join(destino, dep));
  }
}

const PESO_NIVEL: Readonly<Record<ReciboDirigir["veredicto"]["nivel"], number>> = {
  "comprobado-con-fuerza": 3,
  "comprobado-verde-flojo": 2,
  "no-paso": 1,
};

function extraerCosteRecibo(recibo: ReciboDirigir, costeExplicito?: number): number | null {
  if (costeExplicito !== undefined && Number.isFinite(costeExplicito) && costeExplicito >= 0) return costeExplicito;
  const pagado = recibo.totales.costePagadoUSD;
  if (!esSinDato(pagado) && Number.isFinite(pagado) && pagado >= 0) return pagado;
  const lista = recibo.totales.costeListaUSD;
  if (!esSinDato(lista) && Number.isFinite(lista) && lista >= 0) return lista;
  return null;
}

function extraerFuerza(recibo: ReciboDirigir): {
  readonly origen: "fuera-de-muestra" | "en-muestra" | "sin-medir";
  readonly atrapadas: number;
  readonly juzgadas: number;
  readonly porcentaje: number | null;
  readonly cotaBajaWilson: number;
} {
  const f = recibo.comprobacion.fuerza;
  if (esSinDato(f)) {
    return { origen: "sin-medir", atrapadas: 0, juzgadas: 0, porcentaje: null, cotaBajaWilson: 0 };
  }
  const sumar = (archivos: readonly { readonly estado: string; readonly atrapadas: number; readonly juzgadas: number }[]) => {
    let atrapadas = 0;
    let juzgadas = 0;
    for (const a of archivos) {
      if (a.estado !== "medido") continue;
      atrapadas += a.atrapadas;
      juzgadas += a.juzgadas;
    }
    return { atrapadas, juzgadas };
  };

  if (!esSinDato(f.fueraDeMuestra)) {
    const fm = sumar(f.fueraDeMuestra.despues.archivos);
    if (fm.juzgadas > 0) {
      return {
        origen: "fuera-de-muestra",
        atrapadas: fm.atrapadas,
        juzgadas: fm.juzgadas,
        porcentaje: fm.atrapadas / fm.juzgadas,
        cotaBajaWilson: intervaloWilson(fm.atrapadas, fm.juzgadas).bajo,
      };
    }
  }
  const em = sumar(f.despues.bruta);
  if (em.juzgadas > 0) {
    return {
      origen: "en-muestra",
      atrapadas: em.atrapadas,
      juzgadas: em.juzgadas,
      porcentaje: em.atrapadas / em.juzgadas,
      cotaBajaWilson: intervaloWilson(em.atrapadas, em.juzgadas).bajo,
    };
  }
  return { origen: "sin-medir", atrapadas: 0, juzgadas: 0, porcentaje: null, cotaBajaWilson: 0 };
}

/** Extrae las métricas objetivas de un candidato a partir de su recibo sellado y sello de guardián. */
export function extraerMetricasCandidato(
  crudo: ResultadoCandidatoCrudo,
  opciones: { readonly claveGuardian?: Buffer | string } = {},
): {
  readonly elegible: boolean;
  readonly motivoDescalificacion?: string;
  readonly metricas: MetricasCandidatoArena;
} {
  const recibo = crudo.recibo;
  const ver = verificarRecibo(recibo);
  const carpetaIntacta = recibo.comprobacion.integridad.carpetaIntacta === true;
  const pruebasVeredicto = recibo.comprobacion.pruebas.veredicto;
  const ultimaGuarda = recibo.comprobacion.guardas.at(-1);
  const sello = crudo.selloGuardian;
  const claveHmac = crudo.claveGuardian ?? opciones.claveGuardian;
  const selloFirmaValida = !sello || !claveHmac || verificarSelloGuardian(sello, claveHmac);
  const selloValido =
    !sello ||
    (selloFirmaValida &&
      sello.version === 1 &&
      sello.algoritmo === "hmac-sha256" &&
      /^[0-9a-f]{64}$/.test(sello.firma) &&
      sello.ok === true &&
      sello.violaciones === 0 &&
      Number.isInteger(sello.baseEjecutadas) &&
      Number.isInteger(sello.ejecutadas) &&
      Number.isInteger(sello.baseSaltadas) &&
      Number.isInteger(sello.saltadas) &&
      (sello.permitirCambiarPruebasBase || (sello.ejecutadas >= sello.baseEjecutadas && sello.saltadas <= sello.baseSaltadas)));
  const guardianOk = selloValido && (ultimaGuarda ? ultimaGuarda.ok : true);
  const fuerza = extraerFuerza(recibo);
  const objecionesSinContestar = recibo.lector.objeciones.filter((o) => o.estado === "sin-contestar").length;
  const lectorEjecutado = recibo.lector.ejecutado;
  const lectorOtraCasa = lectorEjecutado && recibo.lector.mismaCasa === false;
  const costeRealUSD = extraerCosteRecibo(recibo, crudo.costeRealUSD);
  const duracionMs =
    crudo.duracionMs !== undefined && Number.isFinite(crudo.duracionMs) && crudo.duracionMs >= 0
      ? crudo.duracionMs
      : Math.max(0, recibo.totales.duracionMs);

  const metricas: MetricasCandidatoArena = {
    reciboValido: ver.valido,
    carpetaIntacta,
    pruebasVeredicto,
    guardianOk,
    nivelVeredicto: recibo.veredicto.nivel,
    origenFuerza: fuerza.origen,
    atrapadas: fuerza.atrapadas,
    juzgadas: fuerza.juzgadas,
    porcentajeFuerza: fuerza.porcentaje,
    cotaBajaWilson: fuerza.cotaBajaWilson,
    lectorEjecutado,
    lectorOtraCasa,
    objecionesSinContestar,
    costeRealUSD,
    duracionMs,
  };

  if (!ver.valido) {
    return { elegible: false, motivoDescalificacion: `recibo inválido o huella rota (${ver.errores.join("; ")})`, metricas };
  }
  if (!carpetaIntacta) {
    return { elegible: false, motivoDescalificacion: "la carpeta real no quedó intacta durante la corrida", metricas };
  }
  if (pruebasVeredicto !== "comprobado") {
    return { elegible: false, motivoDescalificacion: `las pruebas no pasaron (${pruebasVeredicto})`, metricas };
  }
  if (!guardianOk) {
    return { elegible: false, motivoDescalificacion: "rechazado por el guardián inmutable de pruebas", metricas };
  }
  return { elegible: true, metricas };
}

type RegistroInterno = {
  readonly id: string;
  readonly modelo: string;
  readonly casa: Casa;
  readonly estado: "completado" | "error" | "pendiente-presupuesto";
  readonly elegible: boolean;
  readonly motivoDescalificacion?: string;
  readonly metricas?: MetricasCandidatoArena;
  readonly recibo?: ReciboDirigir;
  readonly selloGuardian?: SelloGuardian;
  readonly rutaCopia?: string;
  readonly rutaRecibo?: string;
  readonly carpetaSalida?: string;
  readonly error?: string;
};

/** Comparador determinista de candidatos de arena (negativo => `a` supera a `b`). */
export function compararCandidatosArena(a: RegistroInterno, b: RegistroInterno): number {
  if (a.elegible !== b.elegible) return a.elegible ? -1 : 1;
  if (a.estado !== b.estado) {
    const peso = (e: RegistroInterno["estado"]) => (e === "completado" ? 3 : e === "pendiente-presupuesto" ? 2 : 1);
    return peso(b.estado) - peso(a.estado);
  }
  if (a.metricas && b.metricas) {
    const ma = a.metricas;
    const mb = b.metricas;
    const nDiff = PESO_NIVEL[mb.nivelVeredicto] - PESO_NIVEL[ma.nivelVeredicto];
    if (nDiff !== 0) return nDiff;
    const sinObjA = ma.objecionesSinContestar === 0;
    const sinObjB = mb.objecionesSinContestar === 0;
    if (sinObjA !== sinObjB) return sinObjA ? -1 : 1;
    if (ma.objecionesSinContestar !== mb.objecionesSinContestar) {
      return ma.objecionesSinContestar - mb.objecionesSinContestar;
    }
    const fmA = ma.origenFuerza === "fuera-de-muestra";
    const fmB = mb.origenFuerza === "fuera-de-muestra";
    if (fmA !== fmB) return fmA ? -1 : 1;
    if (Math.abs(mb.cotaBajaWilson - ma.cotaBajaWilson) > 1e-9) {
      return mb.cotaBajaWilson - ma.cotaBajaWilson;
    }
    const pctA = ma.porcentajeFuerza ?? -1;
    const pctB = mb.porcentajeFuerza ?? -1;
    if (Math.abs(pctB - pctA) > 1e-9) return pctB - pctA;
    if (ma.lectorOtraCasa !== mb.lectorOtraCasa) return ma.lectorOtraCasa ? -1 : 1;
    const cA = ma.costeRealUSD ?? Number.POSITIVE_INFINITY;
    const cB = mb.costeRealUSD ?? Number.POSITIVE_INFINITY;
    if (Math.abs(cA - cB) > 1e-9) return cA - cB;
    if (ma.duracionMs !== mb.duracionMs) return ma.duracionMs - mb.duracionMs;
  }
  return cmpLex(a.id, b.id);
}

function explicarDiferenciaVsGanador(perdedor: RegistroInterno, ganador: RegistroInterno): string {
  if (perdedor.estado === "pendiente-presupuesto") {
    return "Pausado por límite de presupuesto/tiempo antes de completarse.";
  }
  if (perdedor.estado === "error") {
    return `Falló en ejecución: ${perdedor.error ?? "error desconocido"}.`;
  }
  if (!perdedor.elegible) {
    return `Descalificado: ${perdedor.motivoDescalificacion ?? "no superó las guardas objetivas"}.`;
  }
  const mp = perdedor.metricas!;
  const mg = ganador.metricas!;
  if (PESO_NIVEL[mg.nivelVeredicto] !== PESO_NIVEL[mp.nivelVeredicto]) {
    return `Nivel de veredicto inferior (${mp.nivelVeredicto} frente a ${mg.nivelVeredicto} de ${ganador.modelo}).`;
  }
  if (mp.objecionesSinContestar !== mg.objecionesSinContestar) {
    return `Más objeciones sin contestar del lector (${mp.objecionesSinContestar} frente a ${mg.objecionesSinContestar}).`;
  }
  if (mg.origenFuerza === "fuera-de-muestra" && mp.origenFuerza !== "fuera-de-muestra") {
    return `Sin medición fuera de muestra (${mp.origenFuerza}) frente a ${ganador.modelo}.`;
  }
  if (Math.abs(mg.cotaBajaWilson - mp.cotaBajaWilson) > 1e-9) {
    return `Menor cota baja de Wilson (${mp.cotaBajaWilson.toFixed(3)} frente a ${mg.cotaBajaWilson.toFixed(3)} de ${ganador.modelo}).`;
  }
  if (Math.abs((mg.porcentajeFuerza ?? 0) - (mp.porcentajeFuerza ?? 0)) > 1e-9) {
    return `Menor porcentaje de fuerza (${Math.round((mp.porcentajeFuerza ?? 0) * 100)} % frente a ${Math.round((mg.porcentajeFuerza ?? 0) * 100)} %).`;
  }
  if (mg.lectorOtraCasa && !mp.lectorOtraCasa) {
    return `Sin lector independiente de otra casa (ganó ${ganador.modelo} con lectura cruzada).`;
  }
  const cp = mp.costeRealUSD ?? Number.POSITIVE_INFINITY;
  const cg = mg.costeRealUSD ?? Number.POSITIVE_INFINITY;
  if (Math.abs(cp - cg) > 1e-9) {
    return `Mayor coste real ($${cp === Number.POSITIVE_INFINITY ? "sin dato" : cp.toFixed(4)} frente a $${cg === Number.POSITIVE_INFINITY ? "sin dato" : cg.toFixed(4)}).`;
  }
  if (mp.duracionMs !== mg.duracionMs) {
    return `Mayor duración (${mp.duracionMs} ms frente a ${mg.duracionMs} ms).`;
  }
  return `Empate técnico resuelto determinísticamente por identificador frente a ${ganador.id}.`;
}

function describirMotivoGanador(g: RegistroInterno): string {
  const m = g.metricas!;
  const fuerzaTxt =
    m.juzgadas > 0
      ? `${m.atrapadas}/${m.juzgadas} (${Math.round((m.porcentajeFuerza ?? 0) * 100)} %, Wilson bajo ${m.cotaBajaWilson.toFixed(3)}, ${m.origenFuerza})`
      : m.origenFuerza;
  const lectorTxt = m.lectorOtraCasa
    ? `lector otra casa (${m.objecionesSinContestar} objeciones)`
    : m.lectorEjecutado
      ? `lector misma casa (${m.objecionesSinContestar} objeciones)`
      : "sin lector";
  const costeTxt = m.costeRealUSD !== null ? `$${m.costeRealUSD.toFixed(4)}` : "coste sin dato";
  return `Ganador (${g.modelo}, casa ${g.casa}): ${m.nivelVeredicto}, fuerza ${fuerzaTxt}, ${lectorTxt}, ${costeTxt}, ${m.duracionMs} ms.`;
}

function construirClasificacion(registros: readonly RegistroInterno[]): {
  readonly ganador: EvaluacionCandidatoArena | null;
  readonly clasificacion: readonly EvaluacionCandidatoArena[];
} {
  const ordenados = [...registros].sort(compararCandidatosArena);
  const primerElegible = ordenados.find((r) => r.elegible && r.estado === "completado");

  const clasificacion: EvaluacionCandidatoArena[] = ordenados.map((r, idx) => {
    const esGanador = primerElegible !== undefined && r.id === primerElegible.id;
    const motivoResultado = esGanador
      ? describirMotivoGanador(r)
      : r.estado === "pendiente-presupuesto"
        ? "Pausado por límite de presupuesto/tiempo sin perder trabajo previo."
        : r.estado === "error"
          ? `Error de ejecución: ${r.error ?? "desconocido"}`
          : r.elegible
            ? explicarDiferenciaVsGanador(r, primerElegible!)
            : `Descalificado: ${r.motivoDescalificacion ?? "incumple guardas"}`;
    const diferenciaVsGanador = !esGanador && primerElegible ? explicarDiferenciaVsGanador(r, primerElegible) : undefined;
    return {
      posicion: idx + 1,
      id: r.id,
      modelo: r.modelo,
      casa: r.casa,
      estado: r.estado,
      elegible: r.elegible,
      motivoResultado,
      ...(diferenciaVsGanador ? { diferenciaVsGanador } : {}),
      ...(r.metricas ? { metricas: r.metricas } : {}),
      ...(r.recibo ? { recibo: r.recibo } : {}),
      ...(r.selloGuardian ? { selloGuardian: r.selloGuardian } : {}),
      ...(r.rutaCopia ? { rutaCopia: r.rutaCopia } : {}),
      ...(r.rutaRecibo ? { rutaRecibo: r.rutaRecibo } : {}),
      ...(r.carpetaSalida ? { carpetaSalida: r.carpetaSalida } : {}),
      ...(r.error ? { error: r.error } : {}),
    };
  });

  const ganador = primerElegible ? clasificacion.find((c) => c.id === primerElegible.id) ?? null : null;
  return { ganador, clasificacion };
}

/**
 * Ejecuta una Arena Multi-Casa en paralelo sobre el mismo objetivo, manteniendo la carpeta real intacta,
 * pausando limpiamente ante límites duros de presupuesto/duración y eligiendo un ganador determinista.
 */
const CASAS_VALIDAS = new Set<string>(["anthropic", "openrouter", "opencode", "google", "falso", "otra"]);

export async function ejecutarArenaMultiCasa(o: OpcionesArenaMultiCasa): Promise<ResultadoArena> {
  if (!o.objetivo.trim()) throw new ErrorArenaFlota("Falta el objetivo de la arena.", "CONFIG_INVALIDA");
  if (o.clase !== "reforzar" && o.clase !== "cambiar") {
    throw new ErrorArenaFlota(`clase de arena inválida: ${String(o.clase)}`, "CONFIG_INVALIDA");
  }
  if (!Array.isArray(o.candidatos) || o.candidatos.length < 2) {
    throw new ErrorArenaFlota("Una arena multi-casa requiere al menos 2 candidatos.", "CONFIG_INVALIDA");
  }
  if (o.presupuestoMaxUSD !== undefined && (!Number.isFinite(o.presupuestoMaxUSD) || o.presupuestoMaxUSD <= 0)) {
    throw new ErrorArenaFlota(`presupuestoMaxUSD debe ser un número finito > 0 (recibido: ${String(o.presupuestoMaxUSD)}).`, "PRESUPUESTO_INVALIDO");
  }
  if (o.duracionMaxMs !== undefined && (!Number.isInteger(o.duracionMaxMs) || o.duracionMaxMs < 100)) {
    throw new ErrorArenaFlota(`duracionMaxMs debe ser un entero >= 100 ms (recibido: ${String(o.duracionMaxMs)}).`, "PRESUPUESTO_INVALIDO");
  }
  const paralelo = o.paralelo ?? o.candidatos.length;
  if (!Number.isInteger(paralelo) || paralelo < 1) {
    throw new ErrorArenaFlota(`paralelo debe ser un entero >= 1 (recibido: ${String(paralelo)}).`, "CONFIG_INVALIDA");
  }

  const normalizados = o.candidatos.map((c, idx) => {
    const id = c.id ? sanitizarId(c.id) : `${sanitizarId(c.modelo)}-${idx + 1}`;
    const casa: Casa = c.casa ?? casaDe(c.modelo);
    if (!CASAS_VALIDAS.has(casa)) {
      throw new ErrorArenaFlota(`Casa inválida en candidato ${id}: ${String(casa)}`, "CONFIG_INVALIDA");
    }
    return { ...c, id, casa };
  });
  const idsUnicos = new Set(normalizados.map((c) => c.id));
  if (idsUnicos.size !== normalizados.length) {
    throw new ErrorArenaFlota("Los identificadores de candidatos en la arena deben ser únicos.", "CONFIG_INVALIDA");
  }
  const casasDistintas = new Set(normalizados.map((c) => c.casa));
  if (casasDistintas.size < 2) {
    throw new ErrorArenaFlota(
      `Una arena multi-casa exige candidatos de al menos 2 casas distintas (solo se recibió: ${[...casasDistintas].join(", ")}).`,
      "MISMA_CASA",
    );
  }

  const carpeta = path.resolve(o.carpeta);
  const arenaId = o.reanudarDesde?.arenaId ?? o.arenaId ?? `arena-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(3).toString("hex")}`;
  const raizDatos = path.resolve(o.datos, "arena", arenaId);
  const raizSalida = path.resolve(o.salida ?? path.join(raizDatos, "salida"));
  const raizTmp = path.resolve(o.raizTemporal ?? path.join(tmpdir(), "esme-arena"), arenaId);
  await mkdir(raizDatos, { recursive: true });
  await mkdir(raizSalida, { recursive: true });
  await mkdir(raizTmp, { recursive: true });

  const huellaAntes = await huellaIntegridad(carpeta);
  const t0 = Date.now();
  const registros = new Map<string, RegistroInterno>();

  // Si se reanuda desde una pausa previa, re-verificamos criptográficamente cada candidato previo (fail-closed).
  let costeAcumuladoUSD = 0;
  const duracionPreviaMs = o.reanudarDesde?.duracionTotalMs ?? 0;
  if (o.reanudarDesde) {
    if (path.resolve(o.reanudarDesde.carpeta) !== carpeta || o.reanudarDesde.clase !== o.clase) {
      throw new ErrorArenaFlota(
        "No se puede reanudar la arena: la carpeta o clase de reanudarDesde no coincide con la corrida actual.",
        "CONFIG_INVALIDA",
      );
    }
    const mapaNorm = new Map(normalizados.map((c) => [c.id, c]));
    for (const prev of o.reanudarDesde.clasificacion) {
      if (prev.estado !== "completado" || !prev.recibo || !mapaNorm.has(prev.id)) continue;
      const candAct = mapaNorm.get(prev.id)!;
      const reEvaluado = extraerMetricasCandidato(
        {
          recibo: prev.recibo,
          ...(prev.selloGuardian ? { selloGuardian: prev.selloGuardian } : {}),
          ...(prev.rutaCopia ? { rutaCopia: prev.rutaCopia } : {}),
          ...(prev.rutaRecibo ? { rutaRecibo: prev.rutaRecibo } : {}),
          ...(prev.carpetaSalida ? { carpetaSalida: prev.carpetaSalida } : {}),
        },
        ...(o.claveGuardian !== undefined ? [{ claveGuardian: o.claveGuardian }] : []),
      );
      registros.set(prev.id, {
        id: prev.id,
        modelo: candAct.modelo,
        casa: candAct.casa,
        estado: "completado",
        elegible: reEvaluado.elegible,
        ...(reEvaluado.motivoDescalificacion ? { motivoDescalificacion: reEvaluado.motivoDescalificacion } : {}),
        metricas: reEvaluado.metricas,
        recibo: prev.recibo,
        ...(prev.selloGuardian ? { selloGuardian: prev.selloGuardian } : {}),
        ...(prev.rutaCopia ? { rutaCopia: prev.rutaCopia } : {}),
        ...(prev.rutaRecibo ? { rutaRecibo: prev.rutaRecibo } : {}),
        ...(prev.carpetaSalida ? { carpetaSalida: prev.carpetaSalida } : {}),
      });
      if (reEvaluado.metricas.costeRealUSD !== null) costeAcumuladoUSD += reEvaluado.metricas.costeRealUSD;
    }
    await o.diario?.anexar({
      flotaId: arenaId,
      tipo: "flota.reanudada",
      datos: {
        completadosPrevios: registros.size,
        costeAcumuladoUSD,
        presupuestoMaxUSD: o.presupuestoMaxUSD ?? null,
        duracionMaxMs: o.duracionMaxMs ?? null,
      },
    });
  } else {
    await o.diario?.anexar({
      flotaId: arenaId,
      tipo: "flota.iniciada",
      datos: {
        clase: o.clase,
        candidatos: normalizados.map((c) => ({ id: c.id, modelo: c.modelo, casa: c.casa })),
        presupuestoMaxUSD: o.presupuestoMaxUSD ?? null,
        duracionMaxMs: o.duracionMaxMs ?? null,
      },
    });
  }

  const porEjecutar = normalizados.filter((c) => !registros.has(c.id));
  const abortPausa = new AbortController();
  const alAbortarExterno = () => abortPausa.abort(o.senal?.reason);
  o.senal?.addEventListener("abort", alAbortarExterno, { once: true });

  let pausaMotivo: string | undefined;
  let timerDuracion: NodeJS.Timeout | undefined;
  if (o.duracionMaxMs !== undefined) {
    const restante = Math.max(1, o.duracionMaxMs - duracionPreviaMs);
    timerDuracion = setTimeout(() => {
      if (!pausaMotivo) {
        pausaMotivo = `duración total alcanzó duracionMaxMs (${o.duracionMaxMs} ms)`;
        abortPausa.abort(new Error(pausaMotivo));
      }
    }, restante);
    timerDuracion.unref();
  }

  const revisarPresupuesto = (): string | undefined => {
    if (pausaMotivo) return pausaMotivo;
    if (o.presupuestoMaxUSD !== undefined && costeAcumuladoUSD >= o.presupuestoMaxUSD) {
      pausaMotivo = `coste acumulado ($${costeAcumuladoUSD.toFixed(4)} USD) alcanzó presupuestoMaxUSD ($${o.presupuestoMaxUSD.toFixed(4)} USD)`;
      abortPausa.abort(new Error(pausaMotivo));
      return pausaMotivo;
    }
    if (o.duracionMaxMs !== undefined && duracionPreviaMs + (Date.now() - t0) >= o.duracionMaxMs) {
      pausaMotivo = `duración total alcanzó duracionMaxMs (${o.duracionMaxMs} ms)`;
      abortPausa.abort(new Error(pausaMotivo));
      return pausaMotivo;
    }
    return undefined;
  };

  const ejecutarUno = async (c: (typeof normalizados)[number]): Promise<void> => {
    const datosCandidato = path.join(raizDatos, "candidatos", c.id);
    const salidaCandidato = path.join(raizSalida, c.id);
    const raizTemporalCandidato = path.join(raizTmp, c.id);
    await mkdir(datosCandidato, { recursive: true });
    await mkdir(salidaCandidato, { recursive: true });
    await mkdir(raizTemporalCandidato, { recursive: true });

    await o.diario?.anexar({
      flotaId: arenaId,
      tipo: "arena.candidato.iniciado",
      nodoId: c.id,
      datos: { modelo: c.modelo, casa: c.casa },
    });

    const tCand = Date.now();
    try {
      let crudo: ResultadoCandidatoCrudo;
      if (o.ejecutorCandidato) {
        crudo = await o.ejecutorCandidato({
          arenaId,
          id: c.id,
          modelo: c.modelo,
          casa: c.casa,
          carpeta,
          objetivo: o.objetivo,
          clase: o.clase,
          datosCandidato,
          salidaCandidato,
          raizTemporalCandidato,
          senal: abortPausa.signal,
        });
      } else {
        const fabrica = c.opcionesDirigir?.fabrica ?? o.opcionesDirigirBase?.fabrica;
        if (!fabrica) {
          throw new ErrorArenaFlota(`Falta \`fabrica\` para ejecutar candidato ${c.id} (${c.modelo}).`, "SIN_FABRICA");
        }
        const baseCandidato = path.join(raizTemporalCandidato, "base");
        await prepararBaseCandidato(carpeta, baseCandidato);
        const resDir: ResultadoDirigir = await dirigir({
          ...o.opcionesDirigirBase,
          ...c.opcionesDirigir,
          fabrica,
          carpeta: baseCandidato,
          objetivo: o.objetivo,
          clase: o.clase,
          ...(o.archivos ? { archivos: o.archivos } : {}),
          ...(o.liston !== undefined ? { liston: o.liston } : { liston: LISTON_DIRIGIR }),
          ...(o.intentos !== undefined ? { intentos: o.intentos } : {}),
          modelo: c.modelo,
          datos: datosCandidato,
          salida: salidaCandidato,
          raizTemporal: path.join(raizTemporalCandidato, "dirigir"),
          senal: abortPausa.signal,
        });
        crudo = {
          recibo: resDir.recibo,
          rutaCopia: resDir.recibo.rastro.copia !== "(ninguna)" ? resDir.recibo.rastro.copia : undefined,
          rutaRecibo: resDir.rutas.json,
          carpetaSalida: resDir.carpetaSalida,
          ...(resDir.selloGuardian ? { selloGuardian: resDir.selloGuardian } : {}),
          duracionMs: Date.now() - tCand,
        };
      }

      // Si la corrida se interrumpió por la pausa de presupuesto/tiempo antes de comprobarse, queda pendiente para reanudar.
      if (pausaMotivo && abortPausa.signal.aborted && crudo.recibo.comprobacion.pruebas.veredicto !== "comprobado") {
        registros.set(c.id, {
          id: c.id,
          modelo: c.modelo,
          casa: c.casa,
          estado: "pendiente-presupuesto",
          elegible: false,
        });
        return;
      }

      const ev = extraerMetricasCandidato(
        crudo,
        ...(o.claveGuardian !== undefined ? [{ claveGuardian: o.claveGuardian }] : []),
      );
      if (ev.metricas.costeRealUSD !== null) costeAcumuladoUSD += ev.metricas.costeRealUSD;
      registros.set(c.id, {
        id: c.id,
        modelo: c.modelo,
        casa: c.casa,
        estado: "completado",
        elegible: ev.elegible,
        ...(ev.motivoDescalificacion ? { motivoDescalificacion: ev.motivoDescalificacion } : {}),
        metricas: ev.metricas,
        recibo: crudo.recibo,
        ...(crudo.selloGuardian ? { selloGuardian: crudo.selloGuardian } : {}),
        ...(crudo.rutaCopia ? { rutaCopia: crudo.rutaCopia } : {}),
        ...(crudo.rutaRecibo ? { rutaRecibo: crudo.rutaRecibo } : {}),
        ...(crudo.carpetaSalida ? { carpetaSalida: crudo.carpetaSalida } : {}),
      });

      await o.diario?.anexar({
        flotaId: arenaId,
        tipo: "arena.candidato.completado",
        nodoId: c.id,
        datos: {
          modelo: c.modelo,
          casa: c.casa,
          elegible: ev.elegible,
          cotaBajaWilson: ev.metricas.cotaBajaWilson,
          costeRealUSD: ev.metricas.costeRealUSD,
          duracionMs: ev.metricas.duracionMs,
        },
      });
      revisarPresupuesto();
    } catch (err) {
      if (pausaMotivo && abortPausa.signal.aborted) {
        // Interrumpido por pausa de presupuesto/tiempo: queda pendiente para reanudar sin marcar fallo destructivo.
        registros.set(c.id, {
          id: c.id,
          modelo: c.modelo,
          casa: c.casa,
          estado: "pendiente-presupuesto",
          elegible: false,
        });
        return;
      }
      registros.set(c.id, {
        id: c.id,
        modelo: c.modelo,
        casa: c.casa,
        estado: "error",
        elegible: false,
        error: (err as Error).message,
      });
    }
  };

  try {
    let cursor = 0;
    const lanzarTrabajador = async (): Promise<void> => {
      while (cursor < porEjecutar.length) {
        if (revisarPresupuesto()) return;
        const cand = porEjecutar[cursor++]!;
        await ejecutarUno(cand);
      }
    };
    const nWorkers = Math.min(paralelo, Math.max(1, porEjecutar.length));
    await Promise.all(Array.from({ length: nWorkers }, () => lanzarTrabajador()));
  } finally {
    if (timerDuracion) clearTimeout(timerDuracion);
    o.senal?.removeEventListener("abort", alAbortarExterno);
    await rm(raizTmp, { recursive: true, force: true }).catch(() => undefined);
  }

  // Los candidatos que no alcanzaron a lanzarse antes de la pausa quedan explícitamente como pendientes.
  const pendientes: { readonly id: string; readonly modelo: string; readonly casa: Casa }[] = [];
  for (const c of normalizados) {
    const reg = registros.get(c.id);
    if (!reg) {
      registros.set(c.id, {
        id: c.id,
        modelo: c.modelo,
        casa: c.casa,
        estado: "pendiente-presupuesto",
        elegible: false,
      });
      pendientes.push({ id: c.id, modelo: c.modelo, casa: c.casa });
    } else if (reg.estado === "pendiente-presupuesto") {
      pendientes.push({ id: c.id, modelo: c.modelo, casa: c.casa });
    }
  }

  const huellaDespues = await huellaIntegridad(carpeta);
  const sep = separarMarcasDelMotor(huellaAntes, huellaDespues);
  const carpetaRealIntacta = sep.reales.length === 0;
  const duracionTotalMs = duracionPreviaMs + (Date.now() - t0);
  const { ganador, clasificacion } = construirClasificacion([...registros.values()]);

  const pausada = Boolean(pausaMotivo && pendientes.length > 0);
  const estado: ResultadoArena["estado"] = pausada
    ? "pausada-presupuesto"
    : ganador && carpetaRealIntacta
      ? "completada"
      : "sin-ganador";

  let decisionPresupuesto: DecisionPresupuestoArena | undefined;
  if (pausada) {
    decisionPresupuesto = {
      opciones: ["continuar-ampliando-presupuesto", "elegir-entre-completados", "cancelar"],
      motivo: pausaMotivo!,
      resumen: `Arena pausada sin destruir trabajo: ${normalizados.length - pendientes.length} de ${normalizados.length} candidatos completados, ${pendientes.length} pendientes. Elige ampliar presupuesto, elegir entre los ya completados o cancelar.`,
      costeAcumuladoUSD,
      duracionTranscurridaMs: duracionTotalMs,
      ...(o.presupuestoMaxUSD !== undefined ? { presupuestoSugeridoUSD: Number((Math.max(o.presupuestoMaxUSD, costeAcumuladoUSD) * 1.5).toFixed(4)) } : {}),
      ...(o.duracionMaxMs !== undefined ? { duracionSugeridaMs: Math.ceil(Math.max(o.duracionMaxMs, duracionTotalMs) * 1.5) } : {}),
    };
    await o.diario?.anexar({
      flotaId: arenaId,
      tipo: "flota.pausada-presupuesto",
      datos: {
        motivo: pausaMotivo!,
        costeAcumuladoUSD,
        duracionTotalMs,
        pendientes: pendientes.map((p) => p.id),
      },
    });
  } else {
    await o.diario?.anexar({
      flotaId: arenaId,
      tipo: ganador ? "arena.ganador" : "flota.fallida",
      datos: {
        estado,
        ganador: ganador ? { id: ganador.id, modelo: ganador.modelo, casa: ganador.casa } : null,
        costeTotalUSD: costeAcumuladoUSD,
        duracionTotalMs,
        carpetaRealIntacta,
      },
    });
  }

  return {
    arenaId,
    estado,
    carpeta,
    objetivo: o.objetivo,
    clase: o.clase,
    carpetaRealIntacta,
    cambiosCarpetaReal: sep.reales,
    ganador: carpetaRealIntacta ? ganador : null,
    clasificacion,
    pendientes,
    costeTotalUSD: costeAcumuladoUSD,
    duracionTotalMs,
    ...(decisionPresupuesto ? { decisionPresupuesto } : {}),
  };
}

// Juez de evolución «Nada cambia sin ensayo».
// Compara un candidato (nueva regla de reparto, prompt, modelo o skill/extensión de la Tienda) frente a la línea base
// sobre pares de recibos/resultados en las mismas tareas: calcula intervalos de Wilson, test exacto de McNemar sobre
// pares discordantes, variación de coste y tiempo, y regresión por tarea; emite un veredicto determinista auditable
// (`promover` | `rechazar-regresion` | `muestra-insuficiente`) que bloquea automáticamente cualquier cambio que degrade
// tareas antes sanas.
import { createHash } from "node:crypto";
import { jsonCanonico, type ReciboDirigir } from "../dirigir/recibo.js";
import { intervaloWilson } from "../fuerza/estadistica.js";
import type { Intervalo } from "../fuerza/tipos.js";

export type TipoCandidatoEnsayo =
  | "regla-reparto"
  | "prompt"
  | "modelo"
  | "skill"
  | "extension-tienda"
  | "politica"
  | "otro";

export type DescripcionCandidato = {
  readonly tipo: TipoCandidatoEnsayo;
  readonly nombre: string;
  readonly version?: string;
  readonly descripcion?: string;
};

export type ResultadoTareaEnsayo = {
  readonly tareaId: string;
  readonly exito: boolean;
  /** Coste real en USD; `null` si no se conoce (nunca se inventa cero). */
  readonly costeUSD: number | null;
  /** Duración total en milisegundos; `null` si no se conoce. */
  readonly duracionMs: number | null;
  /** Fuerza de pruebas (0..1) si se midió; `null` u omitido si no aplica. */
  readonly fuerza?: number | null;
  readonly reciboId?: string;
  readonly huellaRecibo?: string;
  readonly nota?: string;
};

export type ParEnsayo = {
  readonly tareaId: string;
  readonly base: ResultadoTareaEnsayo;
  readonly candidato: ResultadoTareaEnsayo;
};

export type CriterioExitoRecibo = "comprobado-con-fuerza" | "pruebas-comprobadas";

export type PoliticaEnsayo = {
  /** Mínimo de tareas emparejadas para poder promover (por defecto 5). */
  readonly minimoTareas?: number;
  /** Máximo de regresiones permitidas en tareas antes sanas (por defecto 0: tolerancia cero). */
  readonly maxRegresiones?: number;
  /** Nivel de significación del test exacto de McNemar (por defecto 0.05). */
  readonly alfaMcNemar?: number;
  /** Si es `true`, exige mejora estadísticamente significativa en McNemar bilateral (`p <= alfaMcNemar`). Por defecto `false`. */
  readonly exigirSignificanciaMcNemar?: boolean;
  /** Si es `true`, no promueve cuando no hay ningún beneficio medible (ni más éxitos, ni menos coste, ni menos tiempo, ni más fuerza). Por defecto `true`. */
  readonly exigirBeneficioMedible?: boolean;
  /** Límite superior relativo permitido de aumento de coste (p. ej. `0.25` = +25 %). `null` para desactivar. */
  readonly maxAumentoCosteRelativo?: number | null;
  /** Límite superior relativo permitido de aumento de duración (p. ej. `0.25` = +25 %). `null` para desactivar. */
  readonly maxAumentoDuracionRelativo?: number | null;
  /** Caída máxima tolerable de fuerza en una tarea sana (0..1). Por defecto `0.05`; `null` para desactivar. */
  readonly maxCaidaFuerza?: number | null;
  /** Listón mínimo de tasa de éxito del candidato (0..1); opcional. */
  readonly listonMinimoCandidato?: number | null;
};

export type PoliticaEnsayoResuelta = {
  readonly minimoTareas: number;
  readonly maxRegresiones: number;
  readonly alfaMcNemar: number;
  readonly exigirSignificanciaMcNemar: boolean;
  readonly exigirBeneficioMedible: boolean;
  readonly maxAumentoCosteRelativo: number | null;
  readonly maxAumentoDuracionRelativo: number | null;
  readonly maxCaidaFuerza: number | null;
  readonly listonMinimoCandidato: number | null;
};

export type ResultadoMcNemar = {
  readonly regresiones: number;
  readonly mejoras: number;
  readonly discordantes: number;
  /** Valor p exacto bilateral bajo H0: P(regresión) = P(mejora) = 0.5. */
  readonly pValorBilateral: number;
  /** Valor p exacto unilateral a favor de que el candidato mejora la base. */
  readonly pValorMejora: number;
  /** Valor p exacto unilateral a favor de que el candidato empeora la base. */
  readonly pValorRegresion: number;
};

export type VariacionMetrica = {
  readonly paresConDato: number;
  readonly paresSinDato: number;
  readonly totalBase: number | null;
  readonly totalCandidato: number | null;
  readonly mediaBase: number | null;
  readonly mediaCandidato: number | null;
  readonly deltaTotal: number | null;
  /** `(totalCandidato - totalBase) / totalBase`; `null` si no hay datos o `totalBase === 0`. */
  readonly deltaRelativo: number | null;
};

export type EstadoTareaComparada = "mejora" | "regresion" | "estable-sana" | "estable-fallo";

export type ComparacionTareaEnsayo = {
  readonly tareaId: string;
  readonly estado: EstadoTareaComparada;
  readonly baseExito: boolean;
  readonly candidatoExito: boolean;
  readonly deltaCosteUSD: number | null;
  readonly deltaDuracionMs: number | null;
  readonly deltaFuerza: number | null;
  readonly regresionFuerza: boolean;
};

export type DecisionEnsayo = "promover" | "rechazar-regresion" | "muestra-insuficiente";

export type VeredictoEnsayo = {
  readonly version: 1;
  readonly veredicto: DecisionEnsayo;
  readonly candidato: DescripcionCandidato;
  readonly politica: PoliticaEnsayoResuelta;
  readonly resumen: {
    readonly totalTareas: number;
    readonly ambasExito: number;
    readonly mejoras: number;
    readonly regresiones: number;
    readonly ambasFallo: number;
    readonly exitosBase: number;
    readonly exitosCandidato: number;
    readonly tasaBase: number | null;
    readonly tasaCandidato: number | null;
    readonly deltaTasa: number | null;
    readonly wilsonBase: Intervalo;
    readonly wilsonCandidato: Intervalo;
  };
  readonly mcnemar: ResultadoMcNemar;
  readonly costeUSD: VariacionMetrica;
  readonly duracionMs: VariacionMetrica;
  readonly fuerzaMedia: {
    readonly paresConDato: number;
    readonly base: number | null;
    readonly candidato: number | null;
    readonly delta: number | null;
  };
  readonly tareasConRegresion: readonly string[];
  readonly tareasConRegresionFuerza: readonly string[];
  readonly porTarea: readonly ComparacionTareaEnsayo[];
  readonly razones: readonly string[];
  readonly huella: { readonly algoritmo: "sha256"; readonly valor: string };
};

export type ResultadoEmparejamiento = {
  readonly pares: readonly ParEnsayo[];
  readonly soloEnBase: readonly string[];
  readonly soloEnCandidato: readonly string[];
};

const POLITICA_POR_DEFECTO: PoliticaEnsayoResuelta = {
  minimoTareas: 5,
  maxRegresiones: 0,
  alfaMcNemar: 0.05,
  exigirSignificanciaMcNemar: false,
  exigirBeneficioMedible: true,
  maxAumentoCosteRelativo: null,
  maxAumentoDuracionRelativo: null,
  maxCaidaFuerza: 0.05,
  listonMinimoCandidato: null,
};

const cacheLogFactorial: number[] = [0, 0];
function logFactorial(n: number): number {
  for (let i = cacheLogFactorial.length; i <= n; i++) {
    cacheLogFactorial.push(cacheLogFactorial[i - 1]! + Math.log(i));
  }
  return cacheLogFactorial[n]!;
}

/** Probabilidad exacta `P(X = k)` para `X ~ Binomial(n, 0.5)` calculada en espacio logarítmico sin desbordamiento. */
function probBinomialMitad(k: number, n: number): number {
  const logP = logFactorial(n) - logFactorial(k) - logFactorial(n - k) - n * Math.LN2;
  return Math.exp(logP);
}

/**
 * Test exacto de McNemar sobre pares discordantes (`regresiones` = base OK / candidato falla,
 * `mejoras` = base falla / candidato OK).
 */
export function testExactoMcNemar(regresiones: number, mejoras: number): ResultadoMcNemar {
  if (!Number.isInteger(regresiones) || regresiones < 0) {
    throw new RangeError(`testExactoMcNemar: regresiones debe ser entero >= 0, recibido ${regresiones}`);
  }
  if (!Number.isInteger(mejoras) || mejoras < 0) {
    throw new RangeError(`testExactoMcNemar: mejoras debe ser entero >= 0, recibido ${mejoras}`);
  }
  const discordantes = regresiones + mejoras;
  if (discordantes === 0) {
    return {
      regresiones: 0,
      mejoras: 0,
      discordantes: 0,
      pValorBilateral: 1,
      pValorMejora: 1,
      pValorRegresion: 1,
    };
  }

  const cola = (limite: number): number => {
    let suma = 0;
    for (let k = 0; k <= limite; k++) suma += probBinomialMitad(k, discordantes);
    return Math.min(1, Math.max(0, suma));
  };

  const minimo = Math.min(regresiones, mejoras);
  const pValorMejora = cola(regresiones);
  const pValorRegresion = cola(mejoras);
  const pValorBilateral = Math.min(1, 2 * cola(minimo));

  return {
    regresiones,
    mejoras,
    discordantes,
    pValorBilateral,
    pValorMejora,
    pValorRegresion,
  };
}

function esSinDato(x: unknown): x is { readonly sinDato: true; readonly motivo: string } {
  return typeof x === "object" && x !== null && "sinDato" in x && (x as { sinDato?: unknown }).sinDato === true;
}

function numeroValidoONull(x: unknown): number | null {
  if (x === null || x === undefined || esSinDato(x)) return null;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
}

function extraerFuerzaRecibo(recibo: ReciboDirigir): number | null {
  const f = recibo.comprobacion.fuerza;
  if (esSinDato(f)) return null;
  const archivos = !esSinDato(f.fueraDeMuestra)
    ? f.fueraDeMuestra.despues.archivos
    : f.despues.ajustada;
  const porcentajes = archivos.map((a) => a.porcentaje).filter((p): p is number => typeof p === "number" && Number.isFinite(p));
  if (porcentajes.length === 0) return null;
  return porcentajes.reduce((acc, v) => acc + v, 0) / porcentajes.length;
}

export function claveTareaDeRecibo(recibo: ReciboDirigir): string {
  const archivos = [...recibo.objetivo.archivos].sort().join(",");
  return `${recibo.objetivo.clase}:${recibo.objetivo.texto.trim()}[${archivos}]`;
}

/** Convierte un `ReciboDirigir` en un `ResultadoTareaEnsayo` sin inventar datos ausentes. */
export function resultadoDesdeRecibo(
  recibo: ReciboDirigir,
  opciones: { readonly tareaId?: string; readonly criterioExito?: CriterioExitoRecibo } = {},
): ResultadoTareaEnsayo {
  const criterio = opciones.criterioExito ?? "comprobado-con-fuerza";
  const exito = criterio === "comprobado-con-fuerza"
    ? recibo.veredicto.nivel === "comprobado-con-fuerza"
    : recibo.comprobacion.pruebas.veredicto === "comprobado";

  return {
    tareaId: opciones.tareaId ?? claveTareaDeRecibo(recibo),
    exito,
    costeUSD: numeroValidoONull(recibo.totales.costePagadoUSD),
    duracionMs: numeroValidoONull(recibo.totales.duracionMs),
    fuerza: extraerFuerzaRecibo(recibo),
    reciboId: recibo.id,
    huellaRecibo: recibo.huella.valor,
  };
}

/** Empareja dos listas de `ReciboDirigir` (línea base y candidato) sobre las mismas tareas. */
export function emparejarRecibos(
  base: readonly ReciboDirigir[],
  candidato: readonly ReciboDirigir[],
  opciones: {
    readonly claveTarea?: (recibo: ReciboDirigir) => string;
    readonly criterioExito?: CriterioExitoRecibo;
  } = {},
): ResultadoEmparejamiento {
  const clave = opciones.claveTarea ?? claveTareaDeRecibo;
  const mapaBase = new Map<string, ResultadoTareaEnsayo>();
  for (const r of base) {
    const id = clave(r);
    if (mapaBase.has(id)) throw new Error(`tarea duplicada en línea base: ${id}`);
    mapaBase.set(id, resultadoDesdeRecibo(r, { tareaId: id, criterioExito: opciones.criterioExito }));
  }

  const mapaCandidato = new Map<string, ResultadoTareaEnsayo>();
  for (const r of candidato) {
    const id = clave(r);
    if (mapaCandidato.has(id)) throw new Error(`tarea duplicada en candidato: ${id}`);
    mapaCandidato.set(id, resultadoDesdeRecibo(r, { tareaId: id, criterioExito: opciones.criterioExito }));
  }

  const pares: ParEnsayo[] = [];
  const soloEnBase: string[] = [];
  const soloEnCandidato: string[] = [];

  for (const id of [...mapaBase.keys()].sort()) {
    const b = mapaBase.get(id)!;
    const c = mapaCandidato.get(id);
    if (c) pares.push({ tareaId: id, base: b, candidato: c });
    else soloEnBase.push(id);
  }
  for (const id of [...mapaCandidato.keys()].sort()) {
    if (!mapaBase.has(id)) soloEnCandidato.push(id);
  }

  return { pares, soloEnBase, soloEnCandidato };
}

function resolverPolitica(politica: PoliticaEnsayo = {}): PoliticaEnsayoResuelta {
  const resuelta: PoliticaEnsayoResuelta = {
    minimoTareas: politica.minimoTareas ?? POLITICA_POR_DEFECTO.minimoTareas,
    maxRegresiones: politica.maxRegresiones ?? POLITICA_POR_DEFECTO.maxRegresiones,
    alfaMcNemar: politica.alfaMcNemar ?? POLITICA_POR_DEFECTO.alfaMcNemar,
    exigirSignificanciaMcNemar: politica.exigirSignificanciaMcNemar ?? POLITICA_POR_DEFECTO.exigirSignificanciaMcNemar,
    exigirBeneficioMedible: politica.exigirBeneficioMedible ?? POLITICA_POR_DEFECTO.exigirBeneficioMedible,
    maxAumentoCosteRelativo: politica.maxAumentoCosteRelativo === undefined
      ? POLITICA_POR_DEFECTO.maxAumentoCosteRelativo
      : politica.maxAumentoCosteRelativo,
    maxAumentoDuracionRelativo: politica.maxAumentoDuracionRelativo === undefined
      ? POLITICA_POR_DEFECTO.maxAumentoDuracionRelativo
      : politica.maxAumentoDuracionRelativo,
    maxCaidaFuerza: politica.maxCaidaFuerza === undefined
      ? POLITICA_POR_DEFECTO.maxCaidaFuerza
      : politica.maxCaidaFuerza,
    listonMinimoCandidato: politica.listonMinimoCandidato === undefined
      ? POLITICA_POR_DEFECTO.listonMinimoCandidato
      : politica.listonMinimoCandidato,
  };

  if (!Number.isInteger(resuelta.minimoTareas) || resuelta.minimoTareas < 1) {
    throw new RangeError(`minimoTareas debe ser entero >= 1`);
  }
  if (!Number.isInteger(resuelta.maxRegresiones) || resuelta.maxRegresiones < 0) {
    throw new RangeError(`maxRegresiones debe ser entero >= 0`);
  }
  if (!Number.isFinite(resuelta.alfaMcNemar) || !(resuelta.alfaMcNemar > 0 && resuelta.alfaMcNemar < 1)) {
    throw new RangeError(`alfaMcNemar debe ser finito y estar en (0, 1)`);
  }
  if (resuelta.maxAumentoCosteRelativo !== null && (!Number.isFinite(resuelta.maxAumentoCosteRelativo) || resuelta.maxAumentoCosteRelativo < 0)) {
    throw new RangeError(`maxAumentoCosteRelativo debe ser finito y >= 0`);
  }
  if (resuelta.maxAumentoDuracionRelativo !== null && (!Number.isFinite(resuelta.maxAumentoDuracionRelativo) || resuelta.maxAumentoDuracionRelativo < 0)) {
    throw new RangeError(`maxAumentoDuracionRelativo debe ser finito y >= 0`);
  }
  if (resuelta.maxCaidaFuerza !== null && (!Number.isFinite(resuelta.maxCaidaFuerza) || resuelta.maxCaidaFuerza < 0 || resuelta.maxCaidaFuerza > 1)) {
    throw new RangeError(`maxCaidaFuerza debe ser finito y estar en [0, 1]`);
  }
  if (resuelta.listonMinimoCandidato !== null && (!Number.isFinite(resuelta.listonMinimoCandidato) || resuelta.listonMinimoCandidato < 0 || resuelta.listonMinimoCandidato > 1)) {
    throw new RangeError(`listonMinimoCandidato debe ser finito y estar en [0, 1]`);
  }
  return resuelta;
}

function resumirMetrica(valores: readonly (readonly [number | null, number | null])[]): VariacionMetrica {
  let paresConDato = 0;
  let paresSinDato = 0;
  let totalBase = 0;
  let totalCandidato = 0;

  for (const [b, c] of valores) {
    if (b !== null && c !== null && Number.isFinite(b) && Number.isFinite(c)) {
      paresConDato++;
      totalBase += b;
      totalCandidato += c;
    } else {
      paresSinDato++;
    }
  }

  if (paresConDato === 0) {
    return {
      paresConDato: 0,
      paresSinDato,
      totalBase: null,
      totalCandidato: null,
      mediaBase: null,
      mediaCandidato: null,
      deltaTotal: null,
      deltaRelativo: null,
    };
  }

  const deltaTotal = totalCandidato - totalBase;
  return {
    paresConDato,
    paresSinDato,
    totalBase,
    totalCandidato,
    mediaBase: totalBase / paresConDato,
    mediaCandidato: totalCandidato / paresConDato,
    deltaTotal,
    deltaRelativo: totalBase > 0 ? deltaTotal / totalBase : null,
  };
}

/**
 * Evalúa un candidato frente a la línea base sobre pares de resultados de las mismas tareas.
 * Emite un veredicto determinista y auditable con huella SHA-256.
 */
export function evaluarEnsayo(
  candidato: DescripcionCandidato,
  paresEntrada: readonly ParEnsayo[],
  politicaEntrada?: PoliticaEnsayo,
): VeredictoEnsayo {
  if (!candidato.nombre.trim()) throw new Error("el candidato debe tener un nombre no vacío");
  const politica = resolverPolitica(politicaEntrada);

  // Orden determinista lexicográfico por código UTF-16 (independiente del locale del sistema) y rechazo de duplicados.
  const vistos = new Set<string>();
  const pares = [...paresEntrada].sort((a, b) => (a.tareaId < b.tareaId ? -1 : a.tareaId > b.tareaId ? 1 : 0));
  for (const par of pares) {
    if (!par.tareaId.trim()) throw new Error("tareaId no puede estar vacío");
    if (vistos.has(par.tareaId)) throw new Error(`tareaId duplicado en el ensayo: ${par.tareaId}`);
    if (par.base.tareaId !== par.tareaId || par.candidato.tareaId !== par.tareaId) {
      throw new Error(`desajuste de tareaId en par ${par.tareaId}`);
    }
    for (const lado of [par.base, par.candidato]) {
      if (lado.costeUSD !== null && (!Number.isFinite(lado.costeUSD) || lado.costeUSD < 0)) {
        throw new RangeError(`costeUSD inválido en tarea ${par.tareaId}: ${lado.costeUSD}`);
      }
      if (lado.duracionMs !== null && (!Number.isFinite(lado.duracionMs) || lado.duracionMs < 0)) {
        throw new RangeError(`duracionMs inválido en tarea ${par.tareaId}: ${lado.duracionMs}`);
      }
      if (lado.fuerza !== undefined && lado.fuerza !== null && (!Number.isFinite(lado.fuerza) || lado.fuerza < 0 || lado.fuerza > 1)) {
        throw new RangeError(`fuerza inválida en tarea ${par.tareaId}: ${lado.fuerza}`);
      }
    }
    vistos.add(par.tareaId);
  }

  let ambasExito = 0;
  let mejoras = 0;
  let regresiones = 0;
  let ambasFallo = 0;

  const porTarea: ComparacionTareaEnsayo[] = [];
  const tareasConRegresion: string[] = [];
  const tareasConRegresionFuerza: string[] = [];
  const paresCoste: (readonly [number | null, number | null])[] = [];
  const paresDuracion: (readonly [number | null, number | null])[] = [];
  let sumaFuerzaBase = 0;
  let sumaFuerzaCandidato = 0;
  let paresFuerza = 0;

  for (const par of pares) {
    const bOk = par.base.exito;
    const cOk = par.candidato.exito;
    let estado: EstadoTareaComparada;
    if (bOk && cOk) {
      ambasExito++;
      estado = "estable-sana";
    } else if (!bOk && cOk) {
      mejoras++;
      estado = "mejora";
    } else if (bOk && !cOk) {
      regresiones++;
      estado = "regresion";
      tareasConRegresion.push(par.tareaId);
    } else {
      ambasFallo++;
      estado = "estable-fallo";
    }

    const cb = numeroValidoONull(par.base.costeUSD);
    const cc = numeroValidoONull(par.candidato.costeUSD);
    const db = numeroValidoONull(par.base.duracionMs);
    const dc = numeroValidoONull(par.candidato.duracionMs);
    const fb = numeroValidoONull(par.base.fuerza);
    const fc = numeroValidoONull(par.candidato.fuerza);

    paresCoste.push([cb, cc]);
    paresDuracion.push([db, dc]);

    let deltaFuerza: number | null = null;
    let regresionFuerza = false;
    if (fb !== null && fc !== null) {
      paresFuerza++;
      sumaFuerzaBase += fb;
      sumaFuerzaCandidato += fc;
      deltaFuerza = fc - fb;
      if (bOk && cOk && politica.maxCaidaFuerza !== null && fb - fc > politica.maxCaidaFuerza + 1e-12) {
        regresionFuerza = true;
        tareasConRegresionFuerza.push(par.tareaId);
      }
    }

    porTarea.push({
      tareaId: par.tareaId,
      estado,
      baseExito: bOk,
      candidatoExito: cOk,
      deltaCosteUSD: cb !== null && cc !== null ? cc - cb : null,
      deltaDuracionMs: db !== null && dc !== null ? dc - db : null,
      deltaFuerza,
      regresionFuerza,
    });
  }

  const totalTareas = pares.length;
  const exitosBase = ambasExito + regresiones;
  const exitosCandidato = ambasExito + mejoras;
  const tasaBase = totalTareas === 0 ? null : exitosBase / totalTareas;
  const tasaCandidato = totalTareas === 0 ? null : exitosCandidato / totalTareas;
  const deltaTasa = tasaBase !== null && tasaCandidato !== null ? tasaCandidato - tasaBase : null;

  const wilsonBase = intervaloWilson(exitosBase, totalTareas);
  const wilsonCandidato = intervaloWilson(exitosCandidato, totalTareas);
  const mcnemar = testExactoMcNemar(regresiones, mejoras);
  const costeUSD = resumirMetrica(paresCoste);
  const duracionMs = resumirMetrica(paresDuracion);
  const fuerzaMedia = {
    paresConDato: paresFuerza,
    base: paresFuerza > 0 ? sumaFuerzaBase / paresFuerza : null,
    candidato: paresFuerza > 0 ? sumaFuerzaCandidato / paresFuerza : null,
    delta: paresFuerza > 0 ? (sumaFuerzaCandidato - sumaFuerzaBase) / paresFuerza : null,
  };

  const razonesRechazo: string[] = [];
  const razonesInsuficiente: string[] = [];
  const razonesPromocion: string[] = [];

  // 1. Bloqueos de regresión (prioridad máxima: incluso en muestras pequeñas, una regresión comprobada bloquea).
  if (regresiones > politica.maxRegresiones) {
    razonesRechazo.push(
      `Regresión en ${regresiones} tarea(s) antes sana(s) (límite ${politica.maxRegresiones}): ${tareasConRegresion.join(", ")}.`,
    );
  }
  if (tareasConRegresionFuerza.length > 0) {
    razonesRechazo.push(
      `Caída de fuerza superior a ${politica.maxCaidaFuerza} en tarea(s) sana(s): ${tareasConRegresionFuerza.join(", ")}.`,
    );
  }
  if (politica.maxAumentoCosteRelativo !== null) {
    if (costeUSD.totalBase === 0 && costeUSD.totalCandidato !== null && costeUSD.totalCandidato > 0) {
      razonesRechazo.push(
        `El coste pasó de $0 a $${costeUSD.totalCandidato.toFixed(4)} USD (supera el límite relativo de ${(politica.maxAumentoCosteRelativo * 100).toFixed(1)} % sobre base $0).`,
      );
    } else if (costeUSD.deltaRelativo !== null && costeUSD.deltaRelativo > politica.maxAumentoCosteRelativo) {
      razonesRechazo.push(
        `El coste aumentó un ${(costeUSD.deltaRelativo * 100).toFixed(1)} % (límite ${(politica.maxAumentoCosteRelativo * 100).toFixed(1)} %).`,
      );
    }
  }
  if (politica.maxAumentoDuracionRelativo !== null) {
    if (duracionMs.totalBase === 0 && duracionMs.totalCandidato !== null && duracionMs.totalCandidato > 0) {
      razonesRechazo.push(
        `La duración pasó de 0 ms a ${Math.round(duracionMs.totalCandidato)} ms (supera el límite relativo de ${(politica.maxAumentoDuracionRelativo * 100).toFixed(1)} % sobre base 0 ms).`,
      );
    } else if (duracionMs.deltaRelativo !== null && duracionMs.deltaRelativo > politica.maxAumentoDuracionRelativo) {
      razonesRechazo.push(
        `La duración aumentó un ${(duracionMs.deltaRelativo * 100).toFixed(1)} % (límite ${(politica.maxAumentoDuracionRelativo * 100).toFixed(1)} %).`,
      );
    }
  }
  if (regresiones > mejoras && mcnemar.pValorRegresion <= politica.alfaMcNemar) {
    razonesRechazo.push(
      `Empeoramiento estadísticamente significativo según McNemar exacto (p=${mcnemar.pValorRegresion.toFixed(4)}).`,
    );
  }
  if (politica.listonMinimoCandidato !== null && tasaCandidato !== null && tasaCandidato < politica.listonMinimoCandidato) {
    razonesRechazo.push(
      `La tasa de éxito del candidato (${(tasaCandidato * 100).toFixed(1)} %) queda por debajo del listón (${(politica.listonMinimoCandidato * 100).toFixed(1)} %).`,
    );
  }

  // 2. Suficiencia estadística / muestral.
  if (totalTareas < politica.minimoTareas) {
    razonesInsuficiente.push(
      `Muestra insuficiente: ${totalTareas} tarea(s) emparejada(s), se requieren al menos ${politica.minimoTareas}.`,
    );
  }
  if (totalTareas > 0 && exitosCandidato === 0) {
    razonesInsuficiente.push(
      "El candidato no aprobó ninguna tarea (0 éxitos): no puede promoverse solo por menor coste o duración.",
    );
  }
  if (politica.exigirSignificanciaMcNemar && (mejoras <= regresiones || mcnemar.pValorBilateral > politica.alfaMcNemar)) {
    razonesInsuficiente.push(
      `Sin significación estadística en McNemar exacto (mejoras=${mejoras}, regresiones=${regresiones}, p=${mcnemar.pValorBilateral.toFixed(4)} > α=${politica.alfaMcNemar}).`,
    );
  }

  const hayMejoraExito = mejoras > regresiones;
  const hayMejoraCoste = costeUSD.deltaTotal !== null && costeUSD.deltaTotal < 0;
  const hayMejoraTiempo = duracionMs.deltaTotal !== null && duracionMs.deltaTotal < 0;
  const hayMejoraFuerza = fuerzaMedia.delta !== null && fuerzaMedia.delta > 0;
  const hayBeneficioMedible = hayMejoraExito || hayMejoraCoste || hayMejoraTiempo || hayMejoraFuerza;

  if (politica.exigirBeneficioMedible && !hayBeneficioMedible) {
    razonesInsuficiente.push(
      "Sin beneficio medible frente a la línea base (ni más éxitos, ni menor coste, ni menor tiempo, ni mayor fuerza).",
    );
  }

  let veredicto: DecisionEnsayo;
  let razones: readonly string[];
  if (razonesRechazo.length > 0) {
    veredicto = "rechazar-regresion";
    razones = razonesRechazo;
  } else if (razonesInsuficiente.length > 0) {
    veredicto = "muestra-insuficiente";
    razones = razonesInsuficiente;
  } else {
    veredicto = "promover";
    razonesPromocion.push(
      `Sin regresiones en ${totalTareas} tarea(s) (${exitosBase}/${totalTareas} → ${exitosCandidato}/${totalTareas}, Wilson candidato [${(wilsonCandidato.bajo * 100).toFixed(1)} %, ${(wilsonCandidato.alto * 100).toFixed(1)} %]).`,
    );
    if (hayMejoraExito) {
      razonesPromocion.push(`Mejora neta en ${mejoras - regresiones} tarea(s) (McNemar p bilateral=${mcnemar.pValorBilateral.toFixed(4)}).`);
    }
    if (hayMejoraCoste && costeUSD.deltaTotal !== null) {
      razonesPromocion.push(`Ahorro de coste total de $${Math.abs(costeUSD.deltaTotal).toFixed(4)} USD.`);
    }
    if (hayMejoraTiempo && duracionMs.deltaTotal !== null) {
      razonesPromocion.push(`Reducción de duración total de ${Math.round(Math.abs(duracionMs.deltaTotal))} ms.`);
    }
    if (hayMejoraFuerza && fuerzaMedia.delta !== null) {
      razonesPromocion.push(`Incremento medio de fuerza de +${(fuerzaMedia.delta * 100).toFixed(1)} puntos porcentuales.`);
    }
    razones = razonesPromocion;
  }

  const cuerpo = {
    version: 1 as const,
    veredicto,
    candidato,
    politica,
    resumen: {
      totalTareas,
      ambasExito,
      mejoras,
      regresiones,
      ambasFallo,
      exitosBase,
      exitosCandidato,
      tasaBase,
      tasaCandidato,
      deltaTasa,
      wilsonBase,
      wilsonCandidato,
    },
    mcnemar,
    costeUSD,
    duracionMs,
    fuerzaMedia,
    tareasConRegresion,
    tareasConRegresionFuerza,
    porTarea,
    razones,
  };

  const valor = createHash("sha256").update(jsonCanonico(cuerpo)).digest("hex");
  return { ...cuerpo, huella: { algoritmo: "sha256", valor } };
}

/** Atajo de alto nivel: empareja y juzga dos conjuntos de `ReciboDirigir`. */
export function evaluarEnsayoRecibos(
  candidato: DescripcionCandidato,
  recibosBase: readonly ReciboDirigir[],
  recibosCandidato: readonly ReciboDirigir[],
  opciones: {
    readonly politica?: PoliticaEnsayo;
    readonly claveTarea?: (recibo: ReciboDirigir) => string;
    readonly criterioExito?: CriterioExitoRecibo;
  } = {},
): VeredictoEnsayo & { readonly emparejamiento: Pick<ResultadoEmparejamiento, "soloEnBase" | "soloEnCandidato"> } {
  const emp = emparejarRecibos(recibosBase, recibosCandidato, {
    claveTarea: opciones.claveTarea,
    criterioExito: opciones.criterioExito,
  });
  const veredicto = evaluarEnsayo(candidato, emp.pares, opciones.politica);
  return {
    ...veredicto,
    emparejamiento: { soloEnBase: emp.soloEnBase, soloEnCandidato: emp.soloEnCandidato },
  };
}

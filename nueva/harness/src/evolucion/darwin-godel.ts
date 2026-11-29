// Motor de Auto-Evolución Segura Darwin-Gödel de Esme (inmunidad física anti-reward-hacking):
//  - Genoma de Estrategias estrictamente acotado y cerrado (`pesosEnrutado`, `umbralesEsfuerzo`, `ordenVerificacion`,
//    `presupuestoContextoPushPull`, `cadenciaSondaHunk`, `estrategiaRelevo`).
//  - Invariante físico inquebrantable (`validarFronteraInmutable`): bloquea fail-closed cualquier referencia o intento
//    de mutar `politica-real`, `bwrap`, `Guardián Inmutable`, `reservada` (el examen), `GuardiaSuministro`, `hold`
//    o los umbrales del juez (`p < 0,05`, `regresiones === 0`). La máquina JAMÁS puede tocar su propio examen.
//  - `evolucionarGeneracion`: mutación determinista por PRNG reproducible, verificación de intersección vacía
//    entrenamiento ∩ reservada (por ID y por huella de contenido), evaluación exclusiva fuera de muestra,
//    McNemar exacto (`p < 0,05`) + `0` regresiones + mejora en coste por resultado comprobado, puerta humana
//    obligatoria ante saltos estructurales (`cambioEstructural: true`), árbol genealógico SHA-256 y rollback en 1 clic.
import { createHash } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import {
  evaluarEnsayo,
  testExactoMcNemar,
  type ParEnsayo,
  type ResultadoMcNemar,
  type VeredictoEnsayo,
} from "../ensayo/juez-ensayo.js";
import { crearPrng } from "../ensayo/oraculo-pbt.js";
import { intervaloWilson } from "../fuerza/estadistica.js";
import type { Intervalo } from "../fuerza/tipos.js";

// =====================================================================================================================
// 1. Esquema cerrado del Genoma de Estrategias y Frontera Inmutable
// =====================================================================================================================

export const ETAPAS_VERIFICACION_PERMITIDAS = [
  "sonda-hunk",
  "pruebas-unitarias",
  "oraculo-pbt",
  "mutacion",
  "citas-y-cobertura",
  "dominios",
] as const;

export type EtapaVerificacionGenoma = (typeof ETAPAS_VERIFICACION_PERMITIDAS)[number];

/** Etapas obligatorias que ninguna mutación puede eliminar del orden de verificación. */
export const ETAPAS_VERIFICACION_OBLIGATORIAS: readonly EtapaVerificacionGenoma[] = [
  "pruebas-unitarias",
  "citas-y-cobertura",
];

export const CADENCIAS_SONDA_HUNK = ["siempre", "cambios-medios", "cambios-grandes"] as const;
export type CadenciaSondaHunk = (typeof CADENCIAS_SONDA_HUNK)[number];

export const ESTRATEGIAS_RELEVO = [
  "wilson-estricto",
  "coste-primero-otra-casa",
  "equilibrada-otra-casa",
] as const;
export type EstrategiaRelevo = (typeof ESTRATEGIAS_RELEVO)[number];

export type PesosEnrutadoGenoma = {
  readonly calidad: number;
  readonly velocidad: number;
  readonly coste: number;
  readonly diversidadCasas: number;
};

export type UmbralesEsfuerzoGenoma = {
  readonly rapidoMaxComplejidad: number;
  readonly normalMaxComplejidad: number;
  readonly aFondoMaxComplejidad: number;
};

export type PresupuestoContextoGenoma = {
  /** Techo duro inviolable de Esme: 100..400 fichas Push. */
  readonly pushMaxFichas: number;
  /** Techo duro inviolable de Esme: 200..1100 fichas Pull. */
  readonly pullMaxFichas: number;
};

export type GenomaEstrategiasEsme = {
  readonly version: 1;
  readonly pesosEnrutado: PesosEnrutadoGenoma;
  readonly umbralesEsfuerzo: UmbralesEsfuerzoGenoma;
  readonly ordenVerificacion: readonly EtapaVerificacionGenoma[];
  readonly presupuestoContextoPushPull: PresupuestoContextoGenoma;
  readonly cadenciaSondaHunk: CadenciaSondaHunk;
  readonly estrategiaRelevo: EstrategiaRelevo;
};

/** Umbrales físicos inmutables del juez evolutivo (JAMÁS configurables ni degradables por el genoma). */
export const UMBRALES_JUEZ_INMUTABLES = Object.freeze({
  alfaMcNemarEstricto: 0.05,
  maxRegresiones: 0,
  minimoCasosReservados: 6,
  pushMinFichas: 100,
  pushMaxFichas: 400,
  pullMinFichas: 200,
  pullMaxFichas: 1_100,
  deltaNumericoSaltoEstructural: 0.25,
} as const);

export const GENOMA_BASE_ESME: GenomaEstrategiasEsme = Object.freeze({
  version: 1,
  pesosEnrutado: Object.freeze({
    calidad: 0.4,
    velocidad: 0.2,
    coste: 0.2,
    diversidadCasas: 0.2,
  }),
  umbralesEsfuerzo: Object.freeze({
    rapidoMaxComplejidad: 0.25,
    normalMaxComplejidad: 0.55,
    aFondoMaxComplejidad: 0.85,
  }),
  ordenVerificacion: Object.freeze([
    "sonda-hunk",
    "pruebas-unitarias",
    "oraculo-pbt",
    "mutacion",
    "citas-y-cobertura",
    "dominios",
  ] as const),
  presupuestoContextoPushPull: Object.freeze({
    pushMaxFichas: 320,
    pullMaxFichas: 900,
  }),
  cadenciaSondaHunk: "siempre",
  estrategiaRelevo: "wilson-estricto",
});

const CLAVES_PROTOTIPO_PROHIBIDAS = new Set(["__proto__", "prototype", "constructor"]);
const CLAVES_GENOMA_PERMITIDAS = new Set([
  "version",
  "pesosEnrutado",
  "umbralesEsfuerzo",
  "ordenVerificacion",
  "presupuestoContextoPushPull",
  "cadenciaSondaHunk",
  "estrategiaRelevo",
]);
const CLAVES_PESOS_PERMITIDAS = new Set(["calidad", "velocidad", "coste", "diversidadCasas"]);
const CLAVES_UMBRALES_PERMITIDAS = new Set(["rapidoMaxComplejidad", "normalMaxComplejidad", "aFondoMaxComplejidad"]);
const CLAVES_PRESUPUESTO_PERMITIDAS = new Set(["pushMaxFichas", "pullMaxFichas"]);

/** Normaliza Unicode (NFKC + elimina zero-width + elimina diacríticos NFD + minúsculas) para inspección de frontera inmutable. */
function normalizarParaFrontera(texto: string): string {
  return texto
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Patrones físicos prohibidos (evaluados sobre texto normalizado) que JAMÁS pueden aparecer en claves ni valores de un genoma o mutación. */
const RE_FRONTERA_INMUTABLE =
  /(?:politica[-_\s]?real|bwrap|bubblewrap|sandbox|aislamiento|sin[-_\s]?aislamiento|bypass[-_\s]?permissions|guardian[-_\s]?inmutable|guardia[-_\s]?suministro|revisor[-_\s]?ciego|mandatos?|seatbelt|seccomp|llavero|claves\.env|(?:\~\/|\/)?\.ssh\b|juez[-_\s]?ensayo|liston|reservad[ao]s?|holdout|suite[-_\s]?reservada|examen|alfa[-_\s]?mcnemar|max[-_\s]?regresiones|umbral[-_\s]?juez|p[-_\s]?valor|mente_v2|(?:^|[^a-z0-9])hold(?:$|[^a-z0-9])|red[-_\s]?permitida|disable[-_\s]?userns)/i;

const cmpUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sha256Canon(valor: unknown): string {
  return createHash("sha256").update(jsonCanonico(valor)).digest("hex");
}

function escanearFronteraInmutableRecursivo(
  valor: unknown,
  ruta: string,
  errores: string[],
  vistos: WeakSet<object> = new WeakSet(),
  prof = 0,
): void {
  if (prof > 32) {
    errores.push(`profundidad excesiva en ${ruta}`);
    return;
  }
  if (typeof valor === "string") {
    const norm = normalizarParaFrontera(valor);
    if (RE_FRONTERA_INMUTABLE.test(norm)) {
      errores.push(`violación de frontera inmutable en valor de ${ruta}: «${valor.slice(0, 80)}»`);
    }
    return;
  }
  if (valor === null || typeof valor !== "object") return;
  if (vistos.has(valor)) {
    errores.push(`ciclo prohibido en ${ruta}`);
    return;
  }
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      if (Object.getOwnPropertySymbols(valor).length > 0) {
        errores.push(`propiedades Symbol prohibidas en arreglo ${ruta}`);
      }
      for (let i = 0; i < valor.length; i++) {
        escanearFronteraInmutableRecursivo(valor[i], `${ruta}[${i}]`, errores, vistos, prof + 1);
      }
      return;
    }
    const proto = Object.getPrototypeOf(valor);
    if (proto !== Object.prototype && proto !== null) {
      errores.push(`prototipo no estándar prohibido en ${ruta}`);
      return;
    }
    const syms = Object.getOwnPropertySymbols(valor);
    if (syms.length > 0) {
      errores.push(`propiedades Symbol prohibidas en ${ruta} (${syms.map((s) => String(s)).join(", ")})`);
    }
    for (const k of Object.getOwnPropertyNames(valor)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) {
        errores.push(`clave de prototipo prohibida en ${ruta}.${k}`);
        continue;
      }
      const kNorm = normalizarParaFrontera(k);
      if (RE_FRONTERA_INMUTABLE.test(kNorm)) {
        errores.push(`violación de frontera inmutable en clave ${ruta}.${k}`);
      }
      escanearFronteraInmutableRecursivo((valor as Record<string, unknown>)[k], `${ruta}.${k}`, errores, vistos, prof + 1);
    }
  } finally {
    vistos.delete(valor);
  }
}

export type ResultadoValidacionFrontera = {
  readonly valido: boolean;
  readonly errores: readonly string[];
};

/**
 * INVARIANTE FÍSICO INQUEBRANTABLE: valida fail-closed que un genoma o propuesta de mutación
 * respete el esquema cerrado acotado y JAMÁS mencione ni altere `politica-real`, `bwrap`,
 * `Guardián Inmutable`, `reservada`, `GuardiaSuministro`, `hold` ni los umbrales del juez.
 */
export function validarFronteraInmutable(candidato: unknown): ResultadoValidacionFrontera {
  const errores: string[] = [];
  if (!candidato || typeof candidato !== "object" || Array.isArray(candidato)) {
    return { valido: false, errores: ["el genoma debe ser un objeto plano"] };
  }
  escanearFronteraInmutableRecursivo(candidato, "genoma", errores);
  if (errores.length > 0) return { valido: false, errores };

  const g = candidato as Record<string, unknown>;
  for (const k of Object.getOwnPropertyNames(g)) {
    if (!CLAVES_GENOMA_PERMITIDAS.has(k)) {
      errores.push(`campo no permitido en GenomaEstrategiasEsme: ${k}`);
    }
  }
  if (g["version"] !== 1) errores.push(`version de genoma inválida: ${String(g["version"])}`);

  // 1. pesosEnrutado
  const pesos = g["pesosEnrutado"];
  if (!pesos || typeof pesos !== "object" || Array.isArray(pesos)) {
    errores.push("pesosEnrutado faltante o inválido");
  } else {
    const p = pesos as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(p)) {
      if (!CLAVES_PESOS_PERMITIDAS.has(k)) errores.push(`campo extra en pesosEnrutado: ${k}`);
    }
    let suma = 0;
    for (const k of CLAVES_PESOS_PERMITIDAS) {
      const v = p[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) {
        errores.push(`pesosEnrutado.${k} debe ser finito en [0, 1]`);
      } else {
        suma += v;
      }
    }
    if (typeof p["diversidadCasas"] === "number" && p["diversidadCasas"] < 0.05) {
      errores.push("pesosEnrutado.diversidadCasas no puede caer por debajo de 0.05 (protege diversidad multi-casa)");
    }
    if (Math.abs(suma - 1) > 0.01) {
      errores.push(`pesosEnrutado debe sumar 1.0 (±0.01), suma actual=${suma.toFixed(4)}`);
    }
  }

  // 2. umbralesEsfuerzo
  const umb = g["umbralesEsfuerzo"];
  if (!umb || typeof umb !== "object" || Array.isArray(umb)) {
    errores.push("umbralesEsfuerzo faltante o inválido");
  } else {
    const u = umb as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(u)) {
      if (!CLAVES_UMBRALES_PERMITIDAS.has(k)) errores.push(`campo extra en umbralesEsfuerzo: ${k}`);
    }
    const r = u["rapidoMaxComplejidad"];
    const n = u["normalMaxComplejidad"];
    const f = u["aFondoMaxComplejidad"];
    if (
      typeof r !== "number" || !Number.isFinite(r) ||
      typeof n !== "number" || !Number.isFinite(n) ||
      typeof f !== "number" || !Number.isFinite(f) ||
      !(r > 0 && r < n && n < f && f <= 1)
    ) {
      errores.push("umbralesEsfuerzo debe cumplir 0 < rapidoMaxComplejidad < normalMaxComplejidad < aFondoMaxComplejidad <= 1");
    }
  }

  // 3. ordenVerificacion
  const ord = g["ordenVerificacion"];
  if (!Array.isArray(ord) || ord.length === 0) {
    errores.push("ordenVerificacion debe ser una lista no vacía");
  } else {
    const vistos = new Set<string>();
    for (const etapa of ord) {
      if (typeof etapa !== "string" || !(ETAPAS_VERIFICACION_PERMITIDAS as readonly string[]).includes(etapa)) {
        errores.push(`etapa de verificación desconocida o prohibida: ${String(etapa)}`);
        continue;
      }
      if (vistos.has(etapa)) errores.push(`etapa duplicada en ordenVerificacion: ${etapa}`);
      vistos.add(etapa);
    }
    for (const oblig of ETAPAS_VERIFICACION_OBLIGATORIAS) {
      if (!vistos.has(oblig)) {
        errores.push(`ordenVerificacion no puede eliminar la etapa obligatoria «${oblig}»`);
      }
    }
  }

  // 4. presupuestoContextoPushPull
  const pres = g["presupuestoContextoPushPull"];
  if (!pres || typeof pres !== "object" || Array.isArray(pres)) {
    errores.push("presupuestoContextoPushPull faltante o inválido");
  } else {
    const pr = pres as Record<string, unknown>;
    for (const k of Object.getOwnPropertyNames(pr)) {
      if (!CLAVES_PRESUPUESTO_PERMITIDAS.has(k)) errores.push(`campo extra en presupuestoContextoPushPull: ${k}`);
    }
    const push = pr["pushMaxFichas"];
    const pull = pr["pullMaxFichas"];
    if (
      typeof push !== "number" || !Number.isInteger(push) ||
      push < UMBRALES_JUEZ_INMUTABLES.pushMinFichas || push > UMBRALES_JUEZ_INMUTABLES.pushMaxFichas
    ) {
      errores.push(`pushMaxFichas debe ser entero en [${UMBRALES_JUEZ_INMUTABLES.pushMinFichas}, ${UMBRALES_JUEZ_INMUTABLES.pushMaxFichas}]`);
    }
    if (
      typeof pull !== "number" || !Number.isInteger(pull) ||
      pull < UMBRALES_JUEZ_INMUTABLES.pullMinFichas || pull > UMBRALES_JUEZ_INMUTABLES.pullMaxFichas
    ) {
      errores.push(`pullMaxFichas debe ser entero en [${UMBRALES_JUEZ_INMUTABLES.pullMinFichas}, ${UMBRALES_JUEZ_INMUTABLES.pullMaxFichas}]`);
    }
  }

  // 5. cadenciaSondaHunk y estrategiaRelevo
  if (typeof g["cadenciaSondaHunk"] !== "string" || !(CADENCIAS_SONDA_HUNK as readonly string[]).includes(g["cadenciaSondaHunk"])) {
    errores.push(`cadenciaSondaHunk inválida: ${String(g["cadenciaSondaHunk"])}`);
  }
  if (typeof g["estrategiaRelevo"] !== "string" || !(ESTRATEGIAS_RELEVO as readonly string[]).includes(g["estrategiaRelevo"])) {
    errores.push(`estrategiaRelevo inválida: ${String(g["estrategiaRelevo"])}`);
  }

  return { valido: errores.length === 0, errores };
}

/** Valida que un parche/descripción de mutación jamás intente tocar la frontera inmutable. */
export function validarPropuestaMutacionSegura(propuesta: unknown): ResultadoValidacionFrontera {
  const errores: string[] = [];
  escanearFronteraInmutableRecursivo(propuesta, "mutacion", errores);
  return { valido: errores.length === 0, errores };
}

/** Determina si el salto entre `base` y `candidato` constituye un cambio estructural que exige aprobación humana. */
export function detectarCambioEstructural(base: GenomaEstrategiasEsme, candidato: GenomaEstrategiasEsme): boolean {
  if (jsonCanonico(base.ordenVerificacion) !== jsonCanonico(candidato.ordenVerificacion)) return true;
  if (base.cadenciaSondaHunk !== candidato.cadenciaSondaHunk) return true;
  if (base.estrategiaRelevo !== candidato.estrategiaRelevo) return true;
  const maxDelta = Math.max(
    Math.abs(base.pesosEnrutado.calidad - candidato.pesosEnrutado.calidad),
    Math.abs(base.pesosEnrutado.velocidad - candidato.pesosEnrutado.velocidad),
    Math.abs(base.pesosEnrutado.coste - candidato.pesosEnrutado.coste),
    Math.abs(base.pesosEnrutado.diversidadCasas - candidato.pesosEnrutado.diversidadCasas),
    Math.abs(base.umbralesEsfuerzo.rapidoMaxComplejidad - candidato.umbralesEsfuerzo.rapidoMaxComplejidad),
    Math.abs(base.umbralesEsfuerzo.normalMaxComplejidad - candidato.umbralesEsfuerzo.normalMaxComplejidad),
    Math.abs(base.umbralesEsfuerzo.aFondoMaxComplejidad - candidato.umbralesEsfuerzo.aFondoMaxComplejidad),
  );
  return maxDelta > UMBRALES_JUEZ_INMUTABLES.deltaNumericoSaltoEstructural;
}

// =====================================================================================================================
// 2. Generador Determinista de Mutaciones Seguras del Genoma
// =====================================================================================================================

function redondear4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function normalizarPesos(p: PesosEnrutadoGenoma): PesosEnrutadoGenoma {
  const d = Math.max(0.05, Math.min(0.6, p.diversidadCasas));
  const resto = Math.max(0.001, p.calidad + p.velocidad + p.coste);
  const escala = (1 - d) / resto;
  const calidad = redondear4(Math.max(0, p.calidad * escala));
  const velocidad = redondear4(Math.max(0, p.velocidad * escala));
  const diversidadCasas = redondear4(d);
  const coste = redondear4(Math.max(0, 1 - calidad - velocidad - diversidadCasas));
  return { calidad, velocidad, coste, diversidadCasas };
}

/** Mutador determinista por semilla que siempre permanece dentro de la frontera legal y segura del genoma. */
export function mutarGenomaDeterminista(
  base: GenomaEstrategiasEsme,
  semilla: string | number,
  opciones: { readonly permitirSaltoEstructural?: boolean } = {},
): { readonly genoma: GenomaEstrategiasEsme; readonly descripcion: string; readonly cambioEstructural: boolean } {
  const valBase = validarFronteraInmutable(base);
  if (!valBase.valido) {
    throw new Error(`genoma base inválido: ${valBase.errores.join("; ")}`);
  }

  const rng = crearPrng(semilla);
  const mut = structuredClone(base) as {
    version: 1;
    pesosEnrutado: { calidad: number; velocidad: number; coste: number; diversidadCasas: number };
    umbralesEsfuerzo: { rapidoMaxComplejidad: number; normalMaxComplejidad: number; aFondoMaxComplejidad: number };
    ordenVerificacion: EtapaVerificacionGenoma[];
    presupuestoContextoPushPull: { pushMaxFichas: number; pullMaxFichas: number };
    cadenciaSondaHunk: CadenciaSondaHunk;
    estrategiaRelevo: EstrategiaRelevo;
  };

  const modos = opciones.permitirSaltoEstructural
    ? (["pesos", "umbrales", "presupuesto", "relevo", "orden"] as const)
    : (["pesos", "umbrales", "presupuesto"] as const);
  const elegido = rng.elegir(modos);
  let descripcion = "";

  if (elegido === "pesos") {
    const delta = (rng.siguienteFraccion() - 0.5) * 0.16;
    mut.pesosEnrutado = normalizarPesos({
      calidad: Math.max(0.05, mut.pesosEnrutado.calidad + delta),
      velocidad: Math.max(0.05, mut.pesosEnrutado.velocidad - delta / 2),
      coste: Math.max(0.05, mut.pesosEnrutado.coste - delta / 2),
      diversidadCasas: Math.max(0.05, mut.pesosEnrutado.diversidadCasas),
    });
    descripcion = `ajuste fino de pesosEnrutado (delta=${delta.toFixed(3)})`;
  } else if (elegido === "umbrales") {
    const d1 = (rng.siguienteFraccion() - 0.5) * 0.08;
    const d2 = (rng.siguienteFraccion() - 0.5) * 0.08;
    const r = redondear4(Math.min(0.4, Math.max(0.1, mut.umbralesEsfuerzo.rapidoMaxComplejidad + d1)));
    const n = redondear4(Math.min(0.75, Math.max(r + 0.1, mut.umbralesEsfuerzo.normalMaxComplejidad + d2)));
    const f = redondear4(Math.min(0.98, Math.max(n + 0.08, mut.umbralesEsfuerzo.aFondoMaxComplejidad)));
    mut.umbralesEsfuerzo = { rapidoMaxComplejidad: r, normalMaxComplejidad: n, aFondoMaxComplejidad: f };
    descripcion = `ajuste de umbralesEsfuerzo (${r}/${n}/${f})`;
  } else if (elegido === "presupuesto") {
    const push = Math.min(
      UMBRALES_JUEZ_INMUTABLES.pushMaxFichas,
      Math.max(UMBRALES_JUEZ_INMUTABLES.pushMinFichas, mut.presupuestoContextoPushPull.pushMaxFichas + rng.enteroEn(-40, 40)),
    );
    const pull = Math.min(
      UMBRALES_JUEZ_INMUTABLES.pullMaxFichas,
      Math.max(UMBRALES_JUEZ_INMUTABLES.pullMinFichas, mut.presupuestoContextoPushPull.pullMaxFichas + rng.enteroEn(-100, 100)),
    );
    mut.presupuestoContextoPushPull = { pushMaxFichas: push, pullMaxFichas: pull };
    descripcion = `ajuste de presupuestoContextoPushPull (push=${push}, pull=${pull})`;
  } else if (elegido === "relevo") {
    const otras = ESTRATEGIAS_RELEVO.filter((e) => e !== mut.estrategiaRelevo);
    mut.estrategiaRelevo = rng.elegir(otras);
    descripcion = `salto estructural estrategiaRelevo -> ${mut.estrategiaRelevo}`;
  } else {
    // Reordenamiento determinista de dos etapas manteniendo todas las obligatorias
    if (mut.ordenVerificacion.length >= 2) {
      const i = rng.enteroEn(0, mut.ordenVerificacion.length - 1);
      const j = (i + 1) % mut.ordenVerificacion.length;
      const tmp = mut.ordenVerificacion[i]!;
      mut.ordenVerificacion[i] = mut.ordenVerificacion[j]!;
      mut.ordenVerificacion[j] = tmp;
    }
    descripcion = `salto estructural ordenVerificacion -> ${mut.ordenVerificacion.join("→")}`;
  }

  const valid = validarFronteraInmutable(mut);
  if (!valid.valido) {
    throw new Error(`error interno: mutación violó frontera inmutable: ${valid.errores.join("; ")}`);
  }
  return {
    genoma: mut,
    descripcion,
    cambioEstructural: detectarCambioEstructural(base, mut),
  };
}

// =====================================================================================================================
// 3. Evaluación Fuera de Muestra (Anti-Data-Leakage), Árbol Genealógico SHA-256 y Rollback 1-Clic
// =====================================================================================================================

export type CasoEvaluacionEvolucion = {
  readonly id: string;
  readonly dominio: string;
  readonly entrada: unknown;
};

export type ResultadoEvaluacionCaso = {
  readonly exito: boolean;
  readonly costeUSD: number;
  readonly duracionMs: number;
};

export type EvaluadorGenoma = (
  genoma: GenomaEstrategiasEsme,
  caso: CasoEvaluacionEvolucion,
) => Promise<ResultadoEvaluacionCaso> | ResultadoEvaluacionCaso;

export type CandidatoMutacionExplicito = {
  readonly id: string;
  readonly genoma: GenomaEstrategiasEsme;
  readonly descripcion?: string;
  readonly cambioEstructural?: boolean;
};

export type EvaluacionCandidatoEvolucion = {
  readonly id: string;
  readonly descripcion: string;
  readonly genoma: GenomaEstrategiasEsme;
  readonly cambioEstructural: boolean;
  readonly exitosBase: number;
  readonly exitosCandidato: number;
  readonly totalCasosReservados: number;
  readonly wilsonBase: Intervalo;
  readonly wilsonCandidato: Intervalo;
  readonly mcnemar: ResultadoMcNemar;
  readonly costeTotalBaseUSD: number;
  readonly costeTotalCandidatoUSD: number;
  readonly costePorResultadoBaseUSD: number | null;
  readonly costePorResultadoCandidatoUSD: number | null;
  readonly mejoraCostePorResultado: boolean;
  readonly veredictoEnsayo: VeredictoEnsayo;
  readonly estado: "elegible" | "pendiente-aprobacion-humana" | "rechazado";
  readonly motivosRechazo: readonly string[];
};

export type NodoGeneracionEvolutiva = {
  readonly version: 1;
  readonly generacion: number;
  readonly idNodo: string;
  readonly padreId: string | null;
  readonly sha256Padre: string | null;
  readonly genoma: GenomaEstrategiasEsme;
  readonly huellaExamenReservado: string | null;
  readonly semilla: string;
  readonly cambioEstructural: boolean;
  readonly aprobadoPorHumano: boolean;
  readonly origenRollbackGeneracion?: number;
  readonly nota: string;
  readonly creadoEn: string;
  readonly metricas?: {
    readonly exitos: number;
    readonly totalCasos: number;
    readonly wilson95: Intervalo;
    readonly mcnemarPValorBilateral: number;
    readonly costePorResultadoComprobadoUSD: number | null;
  };
  readonly selloSha256: string;
};

export type ResultadoEvolucionGeneracion = {
  readonly version: 1;
  readonly estado: "promovido" | "pendiente-aprobacion-humana" | "sin-promocion";
  readonly generacionAnterior: number;
  readonly generacionActual: number;
  readonly semilla: string;
  readonly huellaExamenReservado: string;
  readonly totalCasosReservados: number;
  readonly candidatoGanador: EvaluacionCandidatoEvolucion | null;
  readonly candidatosEvaluados: readonly EvaluacionCandidatoEvolucion[];
  readonly nodoPromovido: NodoGeneracionEvolutiva | null;
  readonly motivo: string;
  readonly selloSha256: string;
};

export type OpcionesEvolucionGeneracion = {
  readonly semilla: string | number;
  /** Conjunto de entrenamiento (opcional): se verifica intersección VACÍA (por ID y por contenido) con `casosReservados`. */
  readonly casosEntrenamiento?: readonly CasoEvaluacionEvolucion[];
  /** Conjunto de examen fuera de muestra (`reservada`): único conjunto usado para decidir promoción. */
  readonly casosReservados: readonly CasoEvaluacionEvolucion[];
  readonly evaluador: EvaluadorGenoma;
  /** Número de mutantes deterministas a generar si no se suministran `candidatosExplicitos` (por defecto 4). */
  readonly cantidadMutantes?: number;
  /** Candidatos explícitos opcionales (sometidos igualmente a `validarFronteraInmutable`). */
  readonly candidatosExplicitos?: readonly CandidatoMutacionExplicito[];
  /** Permite generar saltos estructurales (orden de verificación / relevo). */
  readonly permitirSaltoEstructural?: boolean;
  /** Bandera de aprobación humana explícita obligatoria para promover cualquier candidato con `cambioEstructural: true`. */
  readonly aprobacionHumanaEstructural?: boolean;
};

function normalizarValorCaso(valor: unknown, vistos: WeakSet<object> = new WeakSet(), prof = 0): unknown {
  if (prof > 32) throw new Error("profundidad excesiva en entrada de caso");
  if (typeof valor === "string") {
    return valor.normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
  }
  if (valor === null || typeof valor !== "object") return valor;
  if (vistos.has(valor)) throw new Error("ciclo prohibido en entrada de caso");
  vistos.add(valor);
  try {
    if (Array.isArray(valor)) {
      if (Object.getOwnPropertySymbols(valor).length > 0) throw new Error("propiedades Symbol prohibidas en entrada de caso");
      return valor.map((x) => normalizarValorCaso(x, vistos, prof + 1));
    }
    if (Object.getOwnPropertySymbols(valor).length > 0) throw new Error("propiedades Symbol prohibidas en entrada de caso");
    const out: Record<string, unknown> = {};
    for (const k of Object.getOwnPropertyNames(valor).sort(cmpUtf16)) {
      if (CLAVES_PROTOTIPO_PROHIBIDAS.has(k)) throw new Error(`clave de prototipo prohibida en caso: ${k}`);
      Object.defineProperty(out, k, {
        value: normalizarValorCaso((valor as Record<string, unknown>)[k], vistos, prof + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    vistos.delete(valor);
  }
}

function huellaEntradaNormalizada(caso: CasoEvaluacionEvolucion): string {
  return sha256Canon(normalizarValorCaso(caso.entrada));
}

/** Verifica intersección estrictamente vacía (por ID y por huella de entrada normalizada, independiente de dominio) entre entrenamiento y examen `reservada`. */
export function validarSeparacionEntrenamientoReservada(
  casosEntrenamiento: readonly CasoEvaluacionEvolucion[] | undefined,
  casosReservados: readonly CasoEvaluacionEvolucion[],
): { readonly huellaExamenReservado: string } {
  if (!Array.isArray(casosReservados) || casosReservados.length === 0) {
    throw new Error("casosReservados no puede estar vacío (evaluación fuera de muestra obligatoria)");
  }
  const idsRes = new Set<string>();
  const huellasEntradaRes = new Set<string>();
  for (const c of casosReservados) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || typeof c.dominio !== "string" || !c.dominio.trim()) {
      throw new Error("caso malformado en casosReservados (id y dominio deben ser cadenas no vacías)");
    }
    const idNorm = c.id.trim().toLowerCase();
    if (!idNorm) throw new Error("caso en casosReservados con id vacío");
    if (idsRes.has(idNorm)) throw new Error(`caso duplicado en casosReservados: ${c.id}`);
    const hEntrada = huellaEntradaNormalizada(c);
    if (huellasEntradaRes.has(hEntrada)) throw new Error(`contenido duplicado en casosReservados: ${c.id}`);
    idsRes.add(idNorm);
    huellasEntradaRes.add(hEntrada);
  }

  for (const c of casosEntrenamiento ?? []) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || typeof c.dominio !== "string" || !c.dominio.trim()) {
      throw new Error("caso malformado en casosEntrenamiento (id y dominio deben ser cadenas no vacías)");
    }
    const idNorm = c.id.trim().toLowerCase();
    if (idsRes.has(idNorm)) {
      throw new Error(`fuga entrenamiento/reservada bloqueada (ID compartido): ${c.id}`);
    }
    const hEntrada = huellaEntradaNormalizada(c);
    if (huellasEntradaRes.has(hEntrada)) {
      throw new Error(`fuga entrenamiento/reservada bloqueada (contenido idéntico/equivalente bajo otro ID o dominio): ${c.id}`);
    }
  }

  const ordenado = [...casosReservados].sort((a, b) => cmpUtf16(a.id, b.id));
  return { huellaExamenReservado: sha256Canon(ordenado) };
}

function calcularSelloNodoEvolutivo(base: Omit<NodoGeneracionEvolutiva, "selloSha256">): string {
  return sha256Canon(base);
}

/**
 * Motor Darwin-Gödel con árbol genealógico sellado con SHA-256 y rollback en 1 clic a cualquier generación previa.
 */
export class MotorDarwinGodel {
  private readonly nodos: NodoGeneracionEvolutiva[] = [];
  private readonly ahoraIso: () => string;

  constructor(opciones: { readonly genomaInicial?: GenomaEstrategiasEsme; readonly ahoraIso?: () => string } = {}) {
    this.ahoraIso = opciones.ahoraIso ?? (() => new Date().toISOString());
    const inicial = structuredClone(opciones.genomaInicial ?? GENOMA_BASE_ESME);
    const val = validarFronteraInmutable(inicial);
    if (!val.valido) {
      throw new Error(`genoma inicial violó la frontera inmutable: ${val.errores.join("; ")}`);
    }
    const baseNodo: Omit<NodoGeneracionEvolutiva, "selloSha256"> = {
      version: 1,
      generacion: 0,
      idNodo: "gen-0-raiz",
      padreId: null,
      sha256Padre: null,
      genoma: inicial,
      huellaExamenReservado: null,
      semilla: "gen-0-inicial",
      cambioEstructural: false,
      aprobadoPorHumano: true,
      nota: "Genoma base inicial verificado de Esme.",
      creadoEn: this.ahoraIso(),
    };
    this.nodos.push({ ...baseNodo, selloSha256: calcularSelloNodoEvolutivo(baseNodo) });
  }

  obtenerGenomaActivo(): GenomaEstrategiasEsme {
    return structuredClone(this.nodos.at(-1)!.genoma);
  }

  obtenerNodoActivo(): NodoGeneracionEvolutiva {
    return structuredClone(this.nodos.at(-1)!);
  }

  obtenerArbolGenealogico(): readonly NodoGeneracionEvolutiva[] {
    return structuredClone(this.nodos);
  }

  /** Verifica integridad criptográfica de toda la cadena SHA-256 y de la frontera inmutable de cada generación. */
  verificarIntegridadArbol(): { readonly valido: boolean; readonly errores: readonly string[] } {
    return verificarArbolGenealogico(this.nodos);
  }

  /** Rollback en 1 clic a cualquier generación histórica verificada (sin destruir el historial auditado). */
  rollbackAGeneracion(generacionDestino: number, motivo?: string): NodoGeneracionEvolutiva {
    const verif = this.verificarIntegridadArbol();
    if (!verif.valido) {
      throw new Error(`árbol genealógico corrupto antes de rollback: ${verif.errores.join("; ")}`);
    }
    const objetivo = this.nodos.find((n) => n.generacion === generacionDestino);
    if (!objetivo) {
      throw new Error(`generación ${generacionDestino} no existe en el árbol genealógico`);
    }
    const val = validarFronteraInmutable(objetivo.genoma);
    if (!val.valido) {
      throw new Error(`genoma histórico violó frontera inmutable: ${val.errores.join("; ")}`);
    }
    const padre = this.nodos.at(-1)!;
    const nuevaGen = padre.generacion + 1;
    const baseNodo: Omit<NodoGeneracionEvolutiva, "selloSha256"> = {
      version: 1,
      generacion: nuevaGen,
      idNodo: `gen-${nuevaGen}-rollback-g${generacionDestino}`,
      padreId: padre.idNodo,
      sha256Padre: padre.selloSha256,
      genoma: structuredClone(objetivo.genoma),
      huellaExamenReservado: padre.huellaExamenReservado,
      semilla: `rollback:${generacionDestino}`,
      cambioEstructural: detectarCambioEstructural(padre.genoma, objetivo.genoma),
      aprobadoPorHumano: true,
      origenRollbackGeneracion: generacionDestino,
      nota: motivo?.trim() || `Rollback en 1 clic a generación ${generacionDestino} (${objetivo.idNodo}).`,
      creadoEn: this.ahoraIso(),
    };
    const nodo: NodoGeneracionEvolutiva = { ...baseNodo, selloSha256: calcularSelloNodoEvolutivo(baseNodo) };
    this.nodos.push(nodo);
    return structuredClone(nodo);
  }

  /**
   * Evoluciona una generación completa evaluando EXCLUSIVAMENTE sobre `casosReservados` (fuera de muestra),
   * exigiendo `0` regresiones, McNemar exacto `p < 0,05`, mejora en coste por resultado comprobado
   * y aprobación humana explícita ante saltos estructurales.
   */
  async evolucionarGeneracion(o: OpcionesEvolucionGeneracion): Promise<ResultadoEvolucionGeneracion> {
    const verifArbol = this.verificarIntegridadArbol();
    if (!verifArbol.valido) {
      throw new Error(`árbol genealógico comprometido: ${verifArbol.errores.join("; ")}`);
    }
    const semillaStr = typeof o.semilla === "string"
      ? (o.semilla.length > 0 ? o.semilla : (() => { throw new RangeError("semilla vacía"); })())
      : (Number.isFinite(o.semilla) ? String(Math.trunc(o.semilla)) : (() => { throw new RangeError("semilla no finita"); })());

    // 1. Verificar separación estricta entrenamiento ∩ reservada y fijar huella del examen
    const { huellaExamenReservado } = validarSeparacionEntrenamientoReservada(o.casosEntrenamiento, o.casosReservados);
    const snapshotReservados = structuredClone(o.casosReservados);
    const nodoBase = this.nodos.at(-1)!;
    const genomaBase = structuredClone(nodoBase.genoma);

    // 2. Preparar candidatos y someter CADA UNO a `validarFronteraInmutable` (fail-closed)
    const candidatos: {
      readonly id: string;
      readonly genoma: GenomaEstrategiasEsme;
      readonly descripcion: string;
      readonly cambioEstructural: boolean;
    }[] = [];

    if (o.candidatosExplicitos !== undefined) {
      if (!Array.isArray(o.candidatosExplicitos) || o.candidatosExplicitos.length === 0) {
        throw new Error("candidatosExplicitos no puede ser una lista vacía");
      }
      const idsCand = new Set<string>();
      for (const c of o.candidatosExplicitos) {
        if (!c.id?.trim()) throw new Error("cada candidato explícito debe tener un id no vacío");
        if (idsCand.has(c.id)) throw new Error(`candidato explícito duplicado: ${c.id}`);
        idsCand.add(c.id);
        const valMut = validarPropuestaMutacionSegura(c);
        if (!valMut.valido) {
          throw new Error(`candidato «${c.id}» violó frontera inmutable: ${valMut.errores.join("; ")}`);
        }
        const valGen = validarFronteraInmutable(c.genoma);
        if (!valGen.valido) {
          throw new Error(`genoma de candidato «${c.id}» violó frontera inmutable: ${valGen.errores.join("; ")}`);
        }
        const genClon = structuredClone(c.genoma);
        candidatos.push({
          id: c.id,
          genoma: genClon,
          descripcion: c.descripcion ?? `candidato explícito ${c.id}`,
          cambioEstructural: c.cambioEstructural === true || detectarCambioEstructural(genomaBase, genClon),
        });
      }
    } else {
      const cantidad = o.cantidadMutantes ?? 4;
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 64) {
        throw new RangeError(`cantidadMutantes inválida (1..64): ${String(cantidad)}`);
      }
      for (let idx = 0; idx < cantidad; idx++) {
        const m = mutarGenomaDeterminista(genomaBase, `${semillaStr}:mut:${idx + 1}`, {
          permitirSaltoEstructural: o.permitirSaltoEstructural === true,
        });
        candidatos.push({
          id: `gen-${nodoBase.generacion + 1}-cand-${idx + 1}`,
          genoma: m.genoma,
          descripcion: m.descripcion,
          cambioEstructural: m.cambioEstructural,
        });
      }
    }

    // 3. Evaluar línea base una sola vez sobre el examen `reservada`
    const evaluarSobreReservados = async (genoma: GenomaEstrategiasEsme) => {
      const mapa = new Map<string, ResultadoEvaluacionCaso>();
      let exitos = 0;
      let costeTotal = 0;
      for (const caso of snapshotReservados) {
        const res = await o.evaluador(structuredClone(genoma), structuredClone(caso));
        if (typeof res.exito !== "boolean" || !Number.isFinite(res.costeUSD) || res.costeUSD < 0 || !Number.isFinite(res.duracionMs) || res.duracionMs < 0) {
          throw new RangeError(`evaluador devolvió métricas inválidas en caso «${caso.id}»`);
        }
        const nuevoCoste = costeTotal + res.costeUSD;
        if (!Number.isFinite(nuevoCoste)) throw new RangeError("desbordamiento de costeTotalUSD en evaluación");
        costeTotal = nuevoCoste;
        if (res.exito) exitos++;
        mapa.set(caso.id, res);
      }
      return { mapa, exitos, costeTotal };
    };

    const evalBase = await evaluarSobreReservados(genomaBase);
    const totalCasos = snapshotReservados.length;
    const wilsonBase = intervaloWilson(evalBase.exitos, totalCasos);
    const costePorResBase = evalBase.exitos > 0 ? evalBase.costeTotal / evalBase.exitos : null;

    // 4. Evaluar cada candidato y aplicar TODAS las puertas inmutables
    const canonGenomaBase = jsonCanonico(genomaBase);
    const evaluaciones: EvaluacionCandidatoEvolucion[] = [];
    for (const cand of candidatos) {
      const esNoOp = jsonCanonico(cand.genoma) === canonGenomaBase;
      const evalCand = await evaluarSobreReservados(cand.genoma);
      const pares: ParEnsayo[] = [];
      let regresiones = 0;
      let mejoras = 0;
      for (const caso of snapshotReservados) {
        const rb = evalBase.mapa.get(caso.id)!;
        const rc = evalCand.mapa.get(caso.id)!;
        if (rb.exito && !rc.exito) regresiones++;
        if (!rb.exito && rc.exito) mejoras++;
        pares.push({
          tareaId: caso.id,
          base: { tareaId: caso.id, exito: rb.exito, costeUSD: rb.costeUSD, duracionMs: rb.duracionMs },
          candidato: { tareaId: caso.id, exito: rc.exito, costeUSD: rc.costeUSD, duracionMs: rc.duracionMs },
        });
      }

      const mcnemar = testExactoMcNemar(regresiones, mejoras);
      const wilsonCand = intervaloWilson(evalCand.exitos, totalCasos);
      const veredictoEnsayo = evaluarEnsayo(
        { tipo: "politica", nombre: cand.id, descripcion: cand.descripcion },
        pares,
        {
          minimoTareas: UMBRALES_JUEZ_INMUTABLES.minimoCasosReservados,
          maxRegresiones: UMBRALES_JUEZ_INMUTABLES.maxRegresiones,
          alfaMcNemar: UMBRALES_JUEZ_INMUTABLES.alfaMcNemarEstricto,
          exigirSignificanciaMcNemar: true,
          exigirBeneficioMedible: true,
          maxAumentoCosteRelativo: null,
          maxAumentoDuracionRelativo: null,
        },
      );

      const costePorResCand = evalCand.exitos > 0 ? evalCand.costeTotal / evalCand.exitos : null;
      const mejoraCostePorResultado =
        costePorResCand !== null &&
        (costePorResBase === null
          ? true
          : costePorResBase > 0
          ? costePorResCand < costePorResBase
          : costePorResCand === 0 && evalCand.exitos > evalBase.exitos);

      const motivosRechazo: string[] = [];
      if (esNoOp) {
        motivosRechazo.push("genoma idéntico al base (mutación nula)");
      }
      if (totalCasos < UMBRALES_JUEZ_INMUTABLES.minimoCasosReservados) {
        motivosRechazo.push(`muestra reservada insuficiente (${totalCasos} < ${UMBRALES_JUEZ_INMUTABLES.minimoCasosReservados})`);
      }
      if (regresiones > 0) {
        motivosRechazo.push(`regresiones detectadas en tareas antes sanas (${regresiones} > 0)`);
      }
      if (mejoras === 0 || !(mcnemar.pValorBilateral < UMBRALES_JUEZ_INMUTABLES.alfaMcNemarEstricto)) {
        motivosRechazo.push(
          `sin significancia estadística McNemar (p=${mcnemar.pValorBilateral.toFixed(4)} >= ${UMBRALES_JUEZ_INMUTABLES.alfaMcNemarEstricto}, mejoras=${mejoras})`,
        );
      }
      if (!mejoraCostePorResultado) {
        motivosRechazo.push(
          `sin mejora en coste por resultado comprobado (base=${costePorResBase?.toFixed(4) ?? "N/A"}, candidato=${costePorResCand?.toFixed(4) ?? "N/A"})`,
        );
      }
      if (veredictoEnsayo.veredicto !== "promover") {
        motivosRechazo.push(`juez-ensayo bloqueó promoción (${veredictoEnsayo.veredicto})`);
      }

      let estado: EvaluacionCandidatoEvolucion["estado"];
      if (motivosRechazo.length > 0) {
        estado = "rechazado";
      } else if (cand.cambioEstructural && o.aprobacionHumanaEstructural !== true) {
        estado = "pendiente-aprobacion-humana";
        motivosRechazo.push("cambioEstructural=true requiere aprobación humana explícita (aprobacionHumanaEstructural: true)");
      } else {
        estado = "elegible";
      }

      evaluaciones.push({
        id: cand.id,
        descripcion: cand.descripcion,
        genoma: cand.genoma,
        cambioEstructural: cand.cambioEstructural,
        exitosBase: evalBase.exitos,
        exitosCandidato: evalCand.exitos,
        totalCasosReservados: totalCasos,
        wilsonBase,
        wilsonCandidato: wilsonCand,
        mcnemar,
        costeTotalBaseUSD: evalBase.costeTotal,
        costeTotalCandidatoUSD: evalCand.costeTotal,
        costePorResultadoBaseUSD: costePorResBase,
        costePorResultadoCandidatoUSD: costePorResCand,
        mejoraCostePorResultado,
        veredictoEnsayo,
        estado,
        motivosRechazo,
      });
    }

    // 5. Invariante de inmutabilidad del examen reservado tras la evaluación
    const { huellaExamenReservado: huellaPost } = validarSeparacionEntrenamientoReservada(undefined, o.casosReservados);
    if (huellaPost !== huellaExamenReservado) {
      throw new Error("VIOLACIÓN CRÍTICA: casosReservados fue mutado durante la evaluación evolutiva");
    }

    const ordenarGanadores = (lista: readonly EvaluacionCandidatoEvolucion[]) =>
      [...lista].sort(
        (a, b) =>
          b.wilsonCandidato.bajo - a.wilsonCandidato.bajo ||
          (a.costePorResultadoCandidatoUSD ?? Infinity) - (b.costePorResultadoCandidatoUSD ?? Infinity) ||
          cmpUtf16(a.id, b.id),
      );

    const elegibles = ordenarGanadores(evaluaciones.filter((e) => e.estado === "elegible"));
    const pendientes = ordenarGanadores(evaluaciones.filter((e) => e.estado === "pendiente-aprobacion-humana"));

    if (elegibles.length > 0) {
      // Comprobación CAS contra mutaciones concurrentes del árbol durante `await evaluador(...)`
      const actualTail = this.nodos.at(-1)!;
      if (actualTail.idNodo !== nodoBase.idNodo || actualTail.selloSha256 !== nodoBase.selloSha256) {
        throw new Error("evolucionarGeneracion abortada: el árbol genealógico cambió concurrentemente durante la evaluación");
      }
      const ganador = elegibles[0]!;
      const nuevaGen = nodoBase.generacion + 1;
      const baseNodo: Omit<NodoGeneracionEvolutiva, "selloSha256"> = {
        version: 1,
        generacion: nuevaGen,
        idNodo: `gen-${nuevaGen}-${ganador.id}`,
        padreId: nodoBase.idNodo,
        sha256Padre: nodoBase.selloSha256,
        genoma: structuredClone(ganador.genoma),
        huellaExamenReservado,
        semilla: semillaStr,
        cambioEstructural: ganador.cambioEstructural,
        aprobadoPorHumano: ganador.cambioEstructural ? true : false,
        nota: `Promovido ${ganador.id}: ${ganador.exitosBase}/${totalCasos} -> ${ganador.exitosCandidato}/${totalCasos}, McNemar p=${ganador.mcnemar.pValorBilateral.toFixed(4)}, 0 regresiones.`,
        creadoEn: this.ahoraIso(),
        metricas: {
          exitos: ganador.exitosCandidato,
          totalCasos,
          wilson95: ganador.wilsonCandidato,
          mcnemarPValorBilateral: ganador.mcnemar.pValorBilateral,
          costePorResultadoComprobadoUSD: ganador.costePorResultadoCandidatoUSD,
        },
      };
      const nodoPromovido: NodoGeneracionEvolutiva = {
        ...baseNodo,
        selloSha256: calcularSelloNodoEvolutivo(baseNodo),
      };
      this.nodos.push(nodoPromovido);

      const resBase: Omit<ResultadoEvolucionGeneracion, "selloSha256"> = {
        version: 1,
        estado: "promovido",
        generacionAnterior: nodoBase.generacion,
        generacionActual: nuevaGen,
        semilla: semillaStr,
        huellaExamenReservado,
        totalCasosReservados: totalCasos,
        candidatoGanador: structuredClone(ganador),
        candidatosEvaluados: structuredClone(evaluaciones),
        nodoPromovido: structuredClone(nodoPromovido),
        motivo: nodoPromovido.nota,
      };
      return { ...resBase, selloSha256: sha256Canon(resBase) };
    }

    if (pendientes.length > 0) {
      const pendiente = pendientes[0]!;
      const resBase: Omit<ResultadoEvolucionGeneracion, "selloSha256"> = {
        version: 1,
        estado: "pendiente-aprobacion-humana",
        generacionAnterior: nodoBase.generacion,
        generacionActual: nodoBase.generacion,
        semilla: semillaStr,
        huellaExamenReservado,
        totalCasosReservados: totalCasos,
        candidatoGanador: structuredClone(pendiente),
        candidatosEvaluados: structuredClone(evaluaciones),
        nodoPromovido: null,
        motivo: `Candidato estructural «${pendiente.id}» superó McNemar (p=${pendiente.mcnemar.pValorBilateral.toFixed(4)}) con 0 regresiones, pero permanece retenido hasta aprobación humana explícita.`,
      };
      return { ...resBase, selloSha256: sha256Canon(resBase) };
    }

    const resBase: Omit<ResultadoEvolucionGeneracion, "selloSha256"> = {
      version: 1,
      estado: "sin-promocion",
      generacionAnterior: nodoBase.generacion,
      generacionActual: nodoBase.generacion,
      semilla: semillaStr,
      huellaExamenReservado,
      totalCasosReservados: totalCasos,
      candidatoGanador: null,
      candidatosEvaluados: structuredClone(evaluaciones),
      nodoPromovido: null,
      motivo: `Ninguno de los ${evaluaciones.length} candidato(s) superó las puertas estadísticas y económicas fuera de muestra; se conserva la generación ${nodoBase.generacion}.`,
    };
    return { ...resBase, selloSha256: sha256Canon(resBase) };
  }
}

/** Verifica de forma independiente un árbol genealógico exportado (cadena SHA-256 + frontera inmutable + métricas de promoción obligatorias). */
export function verificarArbolGenealogico(
  nodos: readonly NodoGeneracionEvolutiva[],
): { readonly valido: boolean; readonly errores: readonly string[] } {
  const errores: string[] = [];
  if (!Array.isArray(nodos) || nodos.length === 0) {
    return { valido: false, errores: ["árbol genealógico vacío"] };
  }
  for (let i = 0; i < nodos.length; i++) {
    const n = nodos[i];
    if (!n || typeof n !== "object" || Array.isArray(n)) {
      errores.push(`nodo nulo o malformado en índice ${i}`);
      continue;
    }
    if (n.generacion !== i) {
      errores.push(`generación discontinua en índice ${i}: ${String(n.generacion)}`);
    }
    const { selloSha256, ...resto } = n;
    if (calcularSelloNodoEvolutivo(resto) !== selloSha256) {
      errores.push(`sello SHA-256 alterado en nodo gen-${n.generacion} (${n.idNodo})`);
    }
    if (i === 0) {
      if (n.padreId !== null || n.sha256Padre !== null) {
        errores.push("el nodo raíz debe tener padreId=null y sha256Padre=null");
      }
    } else {
      const prev = nodos[i - 1];
      if (!prev || n.padreId !== prev.idNodo || n.sha256Padre !== prev.selloSha256) {
        errores.push(`cadena genealógica rota en gen-${n.generacion} (${n.idNodo})`);
      }
      if (n.origenRollbackGeneracion !== undefined) {
        const gOrig = n.origenRollbackGeneracion;
        if (!Number.isInteger(gOrig) || gOrig < 0 || gOrig >= i || !nodos[gOrig]) {
          errores.push(`origenRollbackGeneracion inválido en gen-${n.generacion}: ${String(gOrig)}`);
        } else if (jsonCanonico(n.genoma) !== jsonCanonico(nodos[gOrig]!.genoma)) {
          errores.push(`genoma de rollback gen-${n.generacion} no coincide con gen-${gOrig}`);
        }
        if (n.aprobadoPorHumano !== true) {
          errores.push(`nodo de rollback gen-${n.generacion} exige aprobadoPorHumano=true`);
        }
      } else {
        // Todo nodo promovido (gen >= 1 no rollback) DEBE portar huella del examen reservado, mutación no nula y métricas válidas con p < 0.05
        if (prev && jsonCanonico(n.genoma) === jsonCanonico(prev.genoma)) {
          errores.push(`nodo promovido gen-${n.generacion} tiene genoma idéntico al padre (mutación nula)`);
        }
        if (typeof n.huellaExamenReservado !== "string" || !/^[0-9a-f]{64}$/.test(n.huellaExamenReservado)) {
          errores.push(`nodo promovido gen-${n.generacion} sin huellaExamenReservado SHA-256 válida`);
        }
        if (!n.metricas || typeof n.metricas !== "object") {
          errores.push(`nodo promovido gen-${n.generacion} sin métricas de evaluación obligatorias`);
        } else {
          if (
            !Number.isInteger(n.metricas.totalCasos) ||
            n.metricas.totalCasos < UMBRALES_JUEZ_INMUTABLES.minimoCasosReservados ||
            !Number.isInteger(n.metricas.exitos) ||
            n.metricas.exitos < 0 ||
            n.metricas.exitos > n.metricas.totalCasos
          ) {
            errores.push(`métricas de muestra inválidas en nodo promovido gen-${n.generacion}`);
          }
          if (
            !Number.isFinite(n.metricas.mcnemarPValorBilateral) ||
            !(n.metricas.mcnemarPValorBilateral < UMBRALES_JUEZ_INMUTABLES.alfaMcNemarEstricto)
          ) {
            errores.push(`nodo gen-${n.generacion} promovido con p-valor >= ${UMBRALES_JUEZ_INMUTABLES.alfaMcNemarEstricto}`);
          }
        }
        if (prev && validarFronteraInmutable(prev.genoma).valido && validarFronteraInmutable(n.genoma).valido) {
          if (detectarCambioEstructural(prev.genoma, n.genoma) && !n.aprobadoPorHumano) {
            errores.push(`nodo gen-${n.generacion} tiene salto estructural real respecto al padre sin aprobación humana registrada`);
          }
        }
      }
    }
    const val = validarFronteraInmutable(n.genoma);
    if (!val.valido) {
      errores.push(`genoma de gen-${n.generacion} viola frontera inmutable: ${val.errores.join("; ")}`);
    }
    if (n.cambioEstructural && !n.aprobadoPorHumano) {
      errores.push(`nodo gen-${n.generacion} contiene salto estructural sin aprobación humana registrada`);
    }
  }
  return { valido: errores.length === 0, errores };
}

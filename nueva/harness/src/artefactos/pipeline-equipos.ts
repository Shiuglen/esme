// Orquestador de Pipelines Multi-Casa por Papel (estilo T3 Code × Esme con verificación real por dominio):
//  - Cadenas configurables de etapas (`investigar` → `planificar` → `construir` → `revisar` → `redactar` → `verificar`).
//  - Diversidad obligatoria de casas entre autor y revisor/verificador (`casaDe` + resolución de proveedor).
//  - Tope duro de presupuesto con pausa limpia (`pausado-presupuesto`) y reanudación verificada por SHA-256.
//  - Comprobación obligatoria de la salida de cada etapa mediante `verificador-dominios.ts`.
//  - Recibo consolidado SHA-256 auditable (`verificarReciboPipeline`).
import { createHash } from "node:crypto";
import { jsonCanonico } from "../dirigir/recibo.js";
import { casaDe } from "../dirigir/tipos.js";
import {
  verificarDominio,
  verificarSelloVeredictoDominio,
  type DominioEsme,
  type MapaEntradasDominio,
  type VeredictoDominio,
} from "./verificador-dominios.js";

export const PAPELES_PIPELINE = [
  "investigar",
  "planificar",
  "construir",
  "revisar",
  "redactar",
  "verificar",
] as const;

export type PapelEtapaPipeline = (typeof PAPELES_PIPELINE)[number];

export type SalidaEtapaPipeline<D extends DominioEsme = DominioEsme> = {
  readonly salida: unknown;
  readonly entradaVerificacion: MapaEntradasDominio[D];
  readonly costeUSD: number;
  readonly duracionMs?: number;
  readonly notas?: string;
};

export type ContextoEtapaPipeline = {
  readonly idPipeline: string;
  readonly indice: number;
  readonly etapaId: string;
  readonly papel: PapelEtapaPipeline;
  readonly modelo: string;
  readonly casa: string;
  readonly presupuestoRestanteUSD: number;
  readonly salidasPrevias: Readonly<Record<string, unknown>>;
  readonly veredictosPrevios: Readonly<Record<string, VeredictoDominio>>;
};

export type DefinicionEtapaPipeline<D extends DominioEsme = DominioEsme> = {
  readonly id: string;
  readonly papel: PapelEtapaPipeline;
  readonly modelo: string;
  /** Casa explícita opcional si el modelo usa identificador personalizado. */
  readonly casa?: string;
  readonly dominio: D;
  /** Para etapas `revisar`/`verificar`, etapa autora a contrastar por diversidad de casa (por defecto la etapa autora previa). */
  readonly revisaEtapaId?: string;
  readonly ejecutar: (ctx: ContextoEtapaPipeline) => Promise<SalidaEtapaPipeline<D>>;
};

export type ParDiversidadCasas = {
  readonly etapaAutorId: string;
  readonly casaAutor: string;
  readonly etapaRevisorId: string;
  readonly casaRevisor: string;
  readonly distintaCasa: boolean;
};

export type RegistroEtapaPipeline = {
  readonly id: string;
  readonly papel: PapelEtapaPipeline;
  readonly modelo: string;
  readonly casa: string;
  readonly dominio: DominioEsme;
  readonly estado: "completada" | "fallida-verificacion" | "requiere-confirmacion" | "fallida-ejecucion";
  readonly reutilizada: boolean;
  readonly costeUSD: number;
  readonly duracionMs: number;
  readonly salida: unknown;
  readonly veredicto: VeredictoDominio | null;
  readonly selloSalidaSha256: string;
  readonly error?: string;
};

export type EstadoPipelineEquipos =
  | "completado"
  | "pausado-presupuesto"
  | "pausado-confirmacion"
  | "fallido-verificacion"
  | "fallido-ejecucion"
  | "rechazado-diversidad";

export type ReciboPipelineEquipos = {
  readonly version: 1;
  readonly idPipeline: string;
  readonly estado: EstadoPipelineEquipos;
  readonly exigirDiversidadCasas: boolean;
  readonly diversidadCasas: {
    readonly cumplida: boolean;
    readonly pares: readonly ParDiversidadCasas[];
  };
  readonly presupuestoMaxUSD: number;
  readonly costeTotalUSD: number;
  readonly totalEtapas: number;
  readonly siguienteEtapaIndice: number;
  readonly etapas: readonly RegistroEtapaPipeline[];
  readonly resumenClaro: string;
  readonly selloSha256: string;
};

export type OpcionesPipelineEquipos = {
  readonly idPipeline: string;
  readonly etapas: readonly DefinicionEtapaPipeline<any>[];
  readonly presupuestoMaxUSD: number;
  /** Por defecto `true`: exige que todo `revisar`/`verificar` sea de una casa distinta a la etapa autora revisada. */
  readonly exigirDiversidadCasas?: boolean;
  /** Recibo previo en estado `pausado-presupuesto` o `pausado-confirmacion` desde el cual reanudar. */
  readonly reanudarDesde?: ReciboPipelineEquipos;
};

const PAPELES_REVISORES = new Set<PapelEtapaPipeline>(["revisar", "verificar"]);
const PAPELES_AUTORES = new Set<PapelEtapaPipeline>(["construir", "redactar", "planificar", "investigar"]);

/**
 * Resuelve la casa real de un modelo usando `casaDe()` de Esme como fuente de verdad.
 * Solo permite `casaExplicita` cuando `casaDe(modelo) === "otra"` y sin discrepancia frente al prefijo del proveedor.
 */
export function resolverCasaModelo(modelo: string, casaExplicita?: string): string {
  const explicita = casaExplicita?.trim().toLowerCase();
  const base = casaDe(modelo);
  if (base !== "otra") {
    if (explicita && explicita !== base) {
      throw new Error(`discrepancia de casa: el modelo «${modelo}» pertenece a «${base}», no puede declararse como «${explicita}»`);
    }
    return base;
  }
  const limpio = modelo.trim().toLowerCase();
  const tieneSeparador = /[/:]/.test(limpio);
  const prefijo = tieneSeparador ? (limpio.split(/[/:]/)[0]?.trim() ?? "") : "";
  if (prefijo && /^[a-z0-9_-]{2,32}$/.test(prefijo)) {
    if (explicita && explicita !== prefijo) {
      throw new Error(`discrepancia de casa: el modelo «${modelo}» declara prefijo «${prefijo}», no «${explicita}»`);
    }
    return prefijo;
  }
  if (explicita && /^[a-z0-9_-]{2,32}$/.test(explicita)) return explicita;
  return "desconocida";
}

function sha256Canon(valor: unknown): string {
  return createHash("sha256").update(jsonCanonico(valor)).digest("hex");
}

function calcularSelloPipeline(base: Omit<ReciboPipelineEquipos, "selloSha256">): string {
  return sha256Canon({
    version: base.version,
    idPipeline: base.idPipeline,
    estado: base.estado,
    exigirDiversidadCasas: base.exigirDiversidadCasas,
    diversidadCasas: base.diversidadCasas,
    presupuestoMaxUSD: base.presupuestoMaxUSD,
    costeTotalUSD: base.costeTotalUSD,
    totalEtapas: base.totalEtapas,
    siguienteEtapaIndice: base.siguienteEtapaIndice,
    etapas: base.etapas.map((e) => ({
      id: e.id,
      papel: e.papel,
      modelo: e.modelo,
      casa: e.casa,
      dominio: e.dominio,
      estado: e.estado,
      reutilizada: e.reutilizada,
      costeUSD: e.costeUSD,
      duracionMs: e.duracionMs,
      selloSalidaSha256: e.selloSalidaSha256,
      veredictoSello: e.veredicto?.selloSha256 ?? null,
      veredictoEstado: e.veredicto?.estado ?? null,
      error: e.error ?? null,
    })),
    resumenClaro: base.resumenClaro,
  });
}

/** Verifica criptográficamente el sello SHA-256 consolidado del pipeline y el de cada veredicto de dominio. */
export function verificarReciboPipeline(recibo: ReciboPipelineEquipos): { readonly valido: boolean; readonly motivo?: string } {
  if (!Number.isFinite(recibo.costeTotalUSD) || recibo.costeTotalUSD < 0 || !Number.isFinite(recibo.presupuestoMaxUSD) || recibo.presupuestoMaxUSD <= 0) {
    return { valido: false, motivo: "costeTotalUSD o presupuestoMaxUSD no son finitos/válidos" };
  }
  const { selloSha256, ...resto } = recibo;
  if (calcularSelloPipeline(resto) !== selloSha256) {
    return { valido: false, motivo: "el sello SHA-256 consolidado del pipeline no coincide" };
  }
  for (const e of recibo.etapas) {
    if (!Number.isFinite(e.costeUSD) || e.costeUSD < 0 || !Number.isFinite(e.duracionMs) || e.duracionMs < 0) {
      return { valido: false, motivo: `métricas no finitas en etapa «${e.id}»` };
    }
    if (sha256Canon(e.salida) !== e.selloSalidaSha256) {
      return { valido: false, motivo: `la salida de la etapa «${e.id}» no coincide con selloSalidaSha256` };
    }
    if (e.veredicto) {
      const vv = verificarSelloVeredictoDominio(e.veredicto);
      if (!vv.valido) {
        return { valido: false, motivo: `veredicto de etapa «${e.id}» alterado: ${vv.motivo}` };
      }
    }
  }
  return { valido: true };
}

function evaluarDiversidadCasas(etapas: readonly DefinicionEtapaPipeline<any>[]): {
  readonly cumplida: boolean;
  readonly pares: readonly ParDiversidadCasas[];
} {
  const porId = new Map<string, { id: string; papel: PapelEtapaPipeline; casa: string }>();
  const autoresPrevios: { id: string; papel: PapelEtapaPipeline; casa: string }[] = [];
  const pares: ParDiversidadCasas[] = [];

  for (const et of etapas) {
    const casa = resolverCasaModelo(et.modelo, et.casa);
    const info = { id: et.id, papel: et.papel, casa };

    if (PAPELES_REVISORES.has(et.papel)) {
      if (et.revisaEtapaId !== undefined) {
        const objetivo = porId.get(et.revisaEtapaId);
        if (!objetivo) {
          throw new Error(`etapa «${et.id}» declara revisaEtapaId=«${et.revisaEtapaId}» que no existe en etapas previas`);
        }
        if (!PAPELES_AUTORES.has(objetivo.papel)) {
          throw new Error(
            `etapa «${et.id}» declara revisaEtapaId=«${et.revisaEtapaId}» (${objetivo.papel}), pero solo puede apuntar a una etapa autora`,
          );
        }
        const distinta = objetivo.casa !== "desconocida" && casa !== "desconocida" && objetivo.casa !== casa;
        pares.push({
          etapaAutorId: objetivo.id,
          casaAutor: objetivo.casa,
          etapaRevisorId: et.id,
          casaRevisor: casa,
          distintaCasa: distinta,
        });
      } else {
        // Sin `revisaEtapaId` explícito: exige diversidad de casa frente a TODAS las etapas autoras previas
        for (const autor of autoresPrevios) {
          const distinta = autor.casa !== "desconocida" && casa !== "desconocida" && autor.casa !== casa;
          pares.push({
            etapaAutorId: autor.id,
            casaAutor: autor.casa,
            etapaRevisorId: et.id,
            casaRevisor: casa,
            distintaCasa: distinta,
          });
        }
      }
    }

    porId.set(et.id, info);
    if (PAPELES_AUTORES.has(et.papel)) autoresPrevios.push(info);
  }

  return {
    cumplida: pares.every((p) => p.distintaCasa),
    pares,
  };
}

/**
 * Ejecuta un pipeline multi-casa por papel con diversidad autor/revisor, tope de presupuesto pausable/reanudable,
 * verificación obligatoria por dominio en cada etapa y recibo consolidado SHA-256.
 */
export async function ejecutarPipelineEquipos(o: OpcionesPipelineEquipos): Promise<ReciboPipelineEquipos> {
  if (!o.idPipeline.trim()) throw new Error("idPipeline no puede estar vacío");
  if (o.etapas.length === 0) throw new Error("el pipeline debe definir al menos una etapa");
  if (!Number.isFinite(o.presupuestoMaxUSD) || o.presupuestoMaxUSD <= 0) {
    throw new RangeError(`presupuestoMaxUSD inválido: ${String(o.presupuestoMaxUSD)}`);
  }

  const ids = new Set<string>();
  for (const et of o.etapas) {
    if (!et.id.trim()) throw new Error("cada etapa debe tener un id no vacío");
    if (ids.has(et.id)) throw new Error(`etapa duplicada en pipeline: ${et.id}`);
    if (!PAPELES_PIPELINE.includes(et.papel)) throw new Error(`papel de etapa inválido: ${String(et.papel)}`);
    ids.add(et.id);
  }

  const exigirDiversidadCasas = o.exigirDiversidadCasas ?? true;
  const diversidad = evaluarDiversidadCasas(o.etapas);

  const emitir = (
    estado: EstadoPipelineEquipos,
    etapasReg: readonly RegistroEtapaPipeline[],
    costeTotalUSD: number,
    siguienteEtapaIndice: number,
    resumenClaro: string,
  ): ReciboPipelineEquipos => {
    const base: Omit<ReciboPipelineEquipos, "selloSha256"> = {
      version: 1,
      idPipeline: o.idPipeline,
      estado,
      exigirDiversidadCasas,
      diversidadCasas: diversidad,
      presupuestoMaxUSD: o.presupuestoMaxUSD,
      costeTotalUSD,
      totalEtapas: o.etapas.length,
      siguienteEtapaIndice,
      etapas: etapasReg,
      resumenClaro,
    };
    return { ...base, selloSha256: calcularSelloPipeline(base) };
  };

  // 1. Puerta de diversidad de casas (fail-closed ANTES de gastar tokens/dinero)
  if (exigirDiversidadCasas && !diversidad.cumplida) {
    const violaciones = diversidad.pares
      .filter((p) => !p.distintaCasa)
      .map((p) => `${p.etapaAutorId}(${p.casaAutor}) vs ${p.etapaRevisorId}(${p.casaRevisor})`);
    return emitir(
      "rechazado-diversidad",
      [],
      0,
      0,
      `Pipeline bloqueado por falta de diversidad de casas entre autor y revisor: ${violaciones.join("; ")}.`,
    );
  }

  // 2. Reanudación verificada (si se proporcionó `reanudarDesde`)
  const etapasCompletadas: RegistroEtapaPipeline[] = [];
  const salidasPrevias: Record<string, unknown> = {};
  const veredictosPrevios: Record<string, VeredictoDominio> = {};
  let costeTotalUSD = 0;
  let inicio = 0;

  if (o.reanudarDesde) {
    const verifPrev = verificarReciboPipeline(o.reanudarDesde);
    if (!verifPrev.valido) {
      throw new Error(`no se puede reanudar desde un recibo alterado: ${verifPrev.motivo}`);
    }
    if (o.reanudarDesde.idPipeline !== o.idPipeline) {
      throw new Error(`idPipeline no coincide al reanudar (${o.reanudarDesde.idPipeline} vs ${o.idPipeline})`);
    }
    if (o.reanudarDesde.estado !== "pausado-presupuesto" && o.reanudarDesde.estado !== "pausado-confirmacion") {
      throw new Error(`solo se puede reanudar desde estado pausado (recibido: ${o.reanudarDesde.estado})`);
    }
    for (let i = 0; i < o.reanudarDesde.etapas.length; i++) {
      const prev = o.reanudarDesde.etapas[i]!;
      if (prev.estado !== "completada") break;
      const def = o.etapas[i];
      if (!def || def.id !== prev.id || def.papel !== prev.papel || def.modelo !== prev.modelo || def.dominio !== prev.dominio) {
        throw new Error(`la etapa #${i} (${prev.id}) no coincide con la definición (id/papel/modelo/dominio) al reanudar`);
      }
      etapasCompletadas.push({ ...prev, reutilizada: true });
      salidasPrevias[prev.id] = prev.salida;
      if (prev.veredicto) veredictosPrevios[prev.id] = prev.veredicto;
      costeTotalUSD += prev.costeUSD;
      inicio = i + 1;
    }
  }

  // 3. Ejecución secuencial con control de presupuesto y verificación por dominio tras cada etapa
  for (let i = inicio; i < o.etapas.length; i++) {
    const et = o.etapas[i]!;
    const casa = resolverCasaModelo(et.modelo, et.casa);

    // Si ya se alcanzó el tope de presupuesto antes de lanzar esta etapa → pausar limpiamente
    if (costeTotalUSD >= o.presupuestoMaxUSD) {
      return emitir(
        "pausado-presupuesto",
        etapasCompletadas,
        costeTotalUSD,
        i,
        `Pipeline pausado por presupuesto ($${costeTotalUSD.toFixed(4)} >= $${o.presupuestoMaxUSD.toFixed(4)}) antes de «${et.id}»; ${etapasCompletadas.length}/${o.etapas.length} etapa(s) preservadas para reanudar.`,
      );
    }

    const t0 = Date.now();
    let resEtapa: SalidaEtapaPipeline;
    try {
      resEtapa = await et.ejecutar({
        idPipeline: o.idPipeline,
        indice: i,
        etapaId: et.id,
        papel: et.papel,
        modelo: et.modelo,
        casa,
        presupuestoRestanteUSD: Math.max(0, o.presupuestoMaxUSD - costeTotalUSD),
        salidasPrevias: { ...salidasPrevias },
        veredictosPrevios: { ...veredictosPrevios },
      });
    } catch (err) {
      const duracionMs = Date.now() - t0;
      etapasCompletadas.push({
        id: et.id,
        papel: et.papel,
        modelo: et.modelo,
        casa,
        dominio: et.dominio,
        estado: "fallida-ejecucion",
        reutilizada: false,
        costeUSD: 0,
        duracionMs,
        salida: null,
        veredicto: null,
        selloSalidaSha256: sha256Canon(null),
        error: err instanceof Error ? err.message : String(err),
      });
      return emitir(
        "fallido-ejecucion",
        etapasCompletadas,
        costeTotalUSD,
        i,
        `La etapa «${et.id}» (${et.papel}) falló durante su ejecución: ${err instanceof Error ? err.message : String(err)}.`,
      );
    }

    if (!Number.isFinite(resEtapa.costeUSD) || resEtapa.costeUSD < 0) {
      throw new RangeError(`costeUSD inválido devuelto por la etapa «${et.id}»: ${String(resEtapa.costeUSD)}`);
    }
    const duracionMs = resEtapa.duracionMs ?? Date.now() - t0;
    if (!Number.isFinite(duracionMs) || duracionMs < 0) {
      throw new RangeError(`duracionMs inválida en etapa «${et.id}»: ${String(duracionMs)}`);
    }
    const nuevoCosteTotal = costeTotalUSD + resEtapa.costeUSD;
    if (!Number.isFinite(nuevoCosteTotal)) {
      throw new RangeError(`desbordamiento de costeTotalUSD tras etapa «${et.id}»`);
    }
    costeTotalUSD = nuevoCosteTotal;

    // Verificar obligatoriamente la salida de la etapa en su dominio
    const veredicto = verificarDominio(et.dominio, resEtapa.entradaVerificacion);
    const selloSalidaSha256 = sha256Canon(resEtapa.salida);

    if (veredicto.estado === "rechazado") {
      etapasCompletadas.push({
        id: et.id,
        papel: et.papel,
        modelo: et.modelo,
        casa,
        dominio: et.dominio,
        estado: "fallida-verificacion",
        reutilizada: false,
        costeUSD: resEtapa.costeUSD,
        duracionMs,
        salida: resEtapa.salida,
        veredicto,
        selloSalidaSha256,
        error: veredicto.resumenClaro,
      });
      return emitir(
        "fallido-verificacion",
        etapasCompletadas,
        costeTotalUSD,
        i,
        `Verificación de dominio «${et.dominio}» bloqueó la etapa «${et.id}»: ${veredicto.resumenClaro}`,
      );
    }

    if (veredicto.estado === "requiere-confirmacion") {
      etapasCompletadas.push({
        id: et.id,
        papel: et.papel,
        modelo: et.modelo,
        casa,
        dominio: et.dominio,
        estado: "requiere-confirmacion",
        reutilizada: false,
        costeUSD: resEtapa.costeUSD,
        duracionMs,
        salida: resEtapa.salida,
        veredicto,
        selloSalidaSha256,
      });
      return emitir(
        "pausado-confirmacion",
        etapasCompletadas,
        costeTotalUSD,
        i,
        `La etapa «${et.id}» (${et.dominio}) pausó el pipeline esperando confirmación humana: ${veredicto.resumenClaro}`,
      );
    }

    etapasCompletadas.push({
      id: et.id,
      papel: et.papel,
      modelo: et.modelo,
      casa,
      dominio: et.dominio,
      estado: "completada",
      reutilizada: false,
      costeUSD: resEtapa.costeUSD,
      duracionMs,
      salida: resEtapa.salida,
      veredicto,
      selloSalidaSha256,
    });
    salidasPrevias[et.id] = resEtapa.salida;
    veredictosPrevios[et.id] = veredicto;

    // Si el coste superó el presupuesto (incluso en la última etapa!) o lo agotó con etapas pendientes → pausar por presupuesto
    if (costeTotalUSD > o.presupuestoMaxUSD || (costeTotalUSD >= o.presupuestoMaxUSD && i + 1 < o.etapas.length)) {
      return emitir(
        "pausado-presupuesto",
        etapasCompletadas,
        costeTotalUSD,
        i + 1,
        `Pipeline pausado por presupuesto ($${costeTotalUSD.toFixed(4)} / $${o.presupuestoMaxUSD.toFixed(4)}) tras «${et.id}».`,
      );
    }
  }

  return emitir(
    "completado",
    etapasCompletadas,
    costeTotalUSD,
    o.etapas.length,
    `Pipeline «${o.idPipeline}» completado (${etapasCompletadas.length}/${o.etapas.length} etapas verificadas, coste $${costeTotalUSD.toFixed(4)}).`,
  );
}

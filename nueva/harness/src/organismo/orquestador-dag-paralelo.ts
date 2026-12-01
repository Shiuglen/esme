// Ronda 31 (v3.31.0) — Orquestador DAG Paralelo Real (Planificación Rust CPM + Ejecución por Oleadas `Promise.all`
// sobre motores reales de Esme, estrictamente `sinGpuLocal: true`, `AbortSignal`, redacción profunda y recibo SHA-256).

import { sanearSalidaSinSecretos } from "./adaptador-openai-local.js";
import {
  ejecutarAgenteSweAutonomo,
  type ArchivoProyectoSweV3,
  type LenguajeSweV3,
} from "./agente-swe-autonomo.js";
import {
  ejecutarEnSandboxPoliglota,
  type LenguajePoliglotaV3,
  type PruebaPoliglotaV3,
} from "./ejecutor-poliglota-sandbox.js";
import { validarDestinoNubeSinGpuLocal } from "./motor-streaming-nube.js";
import type { GestorPlaybookAceV3 } from "./playbook-ace-vivo.js";
import {
  analizarGrafoCodigoRust,
  auditarCodigoRust,
  auditarContrasteUiRust,
  buscarHibridoRust,
  comprimirContextoCodigoRust,
  evaluarTorneoVerificadoRust,
  planificarDagParaleloRust,
  sha256Rust,
  type ArchivoCodigoEntradaRustV3,
  type ComparacionTorneoEntradaRustV3,
  type DocumentoBusquedaRustV3,
  type ModoConexionNucleoV3,
  type MotorActivoNucleoV3,
  type OpcionesPuenteRustV3,
  type ParContrasteUiEntradaRustV3,
  type ParticipanteTorneoEntradaRustV3,
  type ResultadoPlanificarDagRustV3,
} from "./puente-nucleo-rust.js";
import { ejecutarTorneoMultimodeloNube } from "./torneo-multimodelo-nube.js";

export const VERSION_ORQUESTADOR_DAG_V3 = "3.31.0" as const;
export const TIMEOUT_DEFECTO_NODO_DAG_MS = 8_000;
export const TIMEOUT_MAX_NODO_DAG_MS = 15_000;

export const MOTORES_DAG_SOPORTADOS_V3 = [
  "auditoria-rust",
  "compresor-contexto",
  "apca-ui",
  "busqueda-hibrida",
  "sandbox",
  "torneo-nube",
  "swe",
] as const;

export type MotorNodoDagV3 = (typeof MOTORES_DAG_SOPORTADOS_V3)[number];

const CONJUNTO_MOTORES_DAG = new Set<string>(MOTORES_DAG_SOPORTADOS_V3);
const RE_RUTA_USUARIO_LOCAL = /(?:\/home|\/Users)\/[^/\s"'<>]+/g;

export interface NodoEntradaOrquestadorDagV3 {
  readonly id: string;
  readonly nombre?: string;
  readonly motor: MotorNodoDagV3 | string;
  readonly dependencias?: readonly string[];
  readonly archivosEscritura?: readonly string[];
  readonly duracionEstimadaMs?: number;
  readonly casa?: string;
  readonly entrada?: Readonly<Record<string, unknown>>;
}

export interface EventoOrquestadorDagV3 {
  readonly tipo: "inicio_plan" | "inicio_oleada" | "nodo_inicio" | "nodo_fin" | "fin_plan";
  readonly marcaTiempoIso: string;
  readonly oleada?: number;
  readonly totalOleadas?: number;
  readonly nodoId?: string;
  readonly motor?: string;
  readonly ok?: boolean;
  readonly duracionMs?: number;
  readonly resumen?: string;
  readonly motivo?: string;
}

export interface SalidaEjecucionNodoDagV3 {
  readonly ok: boolean;
  readonly resumen: string;
  readonly salida?: unknown;
  readonly error?: string;
}

export interface ContextoEjecucionNodoDagV3 {
  readonly oleada: number;
  readonly enRutaCritica: boolean;
  readonly signal?: AbortSignal;
  readonly resultadosPrevios: Readonly<Record<string, ResultadoNodoDagEjecutadoV3>>;
}

export interface SolicitudOrquestadorDagV3 {
  readonly titulo?: string;
  readonly tareas: readonly NodoEntradaOrquestadorDagV3[];
  readonly permitirAutoSerializarConflictos?: boolean;
  readonly continuarAnteFallo?: boolean;
  readonly timeoutPorNodoMs?: number;
  readonly signal?: AbortSignal;
  readonly tokenOculto?: string;
  readonly tokensOcultos?: readonly string[];
}

export interface DependenciasOrquestadorDagV3 {
  readonly opcionesRust?: OpcionesPuenteRustV3;
  readonly onEvento?: (ev: EventoOrquestadorDagV3) => void;
  readonly ejecutorPersonalizado?: (
    nodo: NodoEntradaOrquestadorDagV3,
    ctx: ContextoEjecucionNodoDagV3,
  ) => Promise<SalidaEjecucionNodoDagV3>;
  readonly fetchImpl?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly playbookAce?: GestorPlaybookAceV3;
  readonly tokenOculto?: string;
  readonly tokensOcultos?: readonly string[];
  readonly ahora?: () => Date;
}

export interface ResultadoNodoDagEjecutadoV3 {
  readonly id: string;
  readonly nombre: string;
  readonly motor: string;
  readonly oleada: number;
  readonly ok: boolean;
  readonly enRutaCritica: boolean;
  readonly duracionMs: number;
  readonly resumen: string;
  readonly salida?: unknown;
  readonly error?: string;
  readonly abortado?: boolean;
}

export interface ResultadoOrquestadorDagV3 {
  readonly ok: boolean;
  readonly version: typeof VERSION_ORQUESTADOR_DAG_V3;
  readonly sinGpuLocal: true;
  readonly politicaHardware: "cero-gpu-local";
  readonly titulo: string;
  readonly plan: ResultadoPlanificarDagRustV3;
  readonly resultadosPorNodo: readonly ResultadoNodoDagEjecutadoV3[];
  readonly oleadasEjecutadas: number;
  readonly nodosExitosos: number;
  readonly nodosFallidos: number;
  readonly abortado: boolean;
  readonly duracionRealMs: number;
  readonly sumaDuracionesNodosMs: number;
  readonly factorAceleracionReal: number;
  readonly motorPlanificador: MotorActivoNucleoV3;
  readonly modoConexionRust: ModoConexionNucleoV3;
  readonly reciboSha256: string;
  readonly error?: string;
}

function sanearTextoDag(texto: string, secretos: readonly (string | undefined)[]): string {
  return sanearSalidaSinSecretos(texto, secretos).replace(RE_RUTA_USUARIO_LOCAL, "~");
}

function sanearValorProfundo(
  valor: unknown,
  secretos: readonly (string | undefined)[],
  profundidad = 0,
): unknown {
  if (profundidad > 6) return "[truncado]";
  if (typeof valor === "string") {
    return sanearTextoDag(valor.slice(0, 8_000), secretos);
  }
  if (valor === null || valor === undefined || typeof valor === "number" || typeof valor === "boolean") {
    return valor;
  }
  if (Array.isArray(valor)) {
    return valor.slice(0, 64).map((el) => sanearValorProfundo(el, secretos, profundidad + 1));
  }
  if (typeof valor === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>).slice(0, 64)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = sanearValorProfundo(v, secretos, profundidad + 1);
    }
    return out;
  }
  return String(valor);
}

function acotarTimeoutNodoMs(valor: number | undefined): number {
  const base =
    typeof valor === "number" && Number.isFinite(valor) ? valor : TIMEOUT_DEFECTO_NODO_DAG_MS;
  return Math.max(100, Math.min(TIMEOUT_MAX_NODO_DAG_MS, Math.floor(base)));
}

function validarPoliticaCeroGpuEnNodo(nodo: NodoEntradaOrquestadorDagV3): string | null {
  const candidatos: string[] = [];
  if (typeof nodo.casa === "string" && nodo.casa.trim().length > 0) {
    candidatos.push(nodo.casa.trim());
  }
  const ent = nodo.entrada;
  if (ent && typeof ent === "object") {
    for (const campo of [
      "casa",
      "casaPreferida",
      "proveedor",
      "endpoint",
      "endpointPersonalizado",
      "url",
      "baseUrl",
    ] as const) {
      const val = ent[campo];
      if (typeof val === "string" && val.trim().length > 0) {
        candidatos.push(val.trim());
      }
    }
    for (const campoLista of ["casasOrden", "proveedores", "endpoints"] as const) {
      const lista = ent[campoLista];
      if (Array.isArray(lista)) {
        for (const elem of lista) {
          if (typeof elem === "string" && elem.trim().length > 0) {
            candidatos.push(elem.trim());
          }
        }
      }
    }
    if (Array.isArray(ent.casasNube)) {
      for (const item of ent.casasNube) {
        if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          for (const k of ["proveedor", "casa", "endpoint", "url", "baseUrl"] as const) {
            const v = obj[k];
            if (typeof v === "string" && v.trim().length > 0) {
              candidatos.push(v.trim());
            }
          }
        }
      }
    }
  }
  for (const destino of candidatos) {
    const chk = validarDestinoNubeSinGpuLocal(destino);
    if (!chk.permitido) {
      return `Política 0 GPU local bloqueó nodo '${nodo.id}': ${chk.motivo}`;
    }
  }
  return null;
}

function sanearPlanDag(
  planBase: ResultadoPlanificarDagRustV3,
  secretos: readonly (string | undefined)[],
): ResultadoPlanificarDagRustV3 {
  return {
    ...planBase,
    oleadas: planBase.oleadas.map((ol) => ol.map((id) => sanearTextoDag(id, secretos))),
    ordenTopologico: planBase.ordenTopologico.map((id) => sanearTextoDag(id, secretos)),
    nodos: planBase.nodos.map((n) => ({
      ...n,
      id: sanearTextoDag(n.id, secretos),
    })),
    rutaCritica: planBase.rutaCritica.map((id) => sanearTextoDag(id, secretos)),
    conflictosEscritura: planBase.conflictosEscritura.map((c) => ({
      ...c,
      tareaA: sanearTextoDag(c.tareaA, secretos),
      tareaB: sanearTextoDag(c.tareaB, secretos),
      rutaConflicto: sanearTextoDag(c.rutaConflicto, secretos),
    })),
    conflictosResueltos: planBase.conflictosResueltos.map((c) => ({
      ...c,
      tareaA: sanearTextoDag(c.tareaA, secretos),
      tareaB: sanearTextoDag(c.tareaB, secretos),
      rutaConflicto: sanearTextoDag(c.rutaConflicto, secretos),
    })),
    ...(planBase.nodosEnCiclo
      ? { nodosEnCiclo: planBase.nodosEnCiclo.map((id) => sanearTextoDag(id, secretos)) }
      : {}),
    ...(planBase.error ? { error: sanearTextoDag(planBase.error, secretos) } : {}),
  };
}

async function ejecutarMotorRealNodo(
  nodo: NodoEntradaOrquestadorDagV3,
  deps: DependenciasOrquestadorDagV3,
  timeoutMs: number,
  tokenPrincipal: string | undefined,
): Promise<SalidaEjecucionNodoDagV3> {
  const ent = (nodo.entrada && typeof nodo.entrada === "object" ? nodo.entrada : {}) as Record<
    string,
    unknown
  >;
  const optsRust = deps.opcionesRust;

  switch (nodo.motor) {
    case "auditoria-rust": {
      if (Array.isArray(ent.archivos)) {
        const archivos: ArchivoCodigoEntradaRustV3[] = ent.archivos
          .filter(
            (a): a is Record<string, unknown> =>
              Boolean(a && typeof a === "object" && typeof (a as Record<string, unknown>).ruta === "string"),
          )
          .map((a) => ({
            ruta: String(a.ruta),
            contenido: String(a.contenido ?? ""),
          }));
        const grafo = await analizarGrafoCodigoRust({ archivos }, optsRust);
        const exigirCeroCiclos = ent.exigirCeroCiclos === true;
        const ok = exigirCeroCiclos ? grafo.ciclos.length === 0 : true;
        return {
          ok,
          resumen: `Grafo Rust (${grafo.motorActivo}): ${grafo.archivos.length} archivos, ${grafo.aristas.length} aristas, ${grafo.ciclos.length} ciclos.`,
          salida: {
            archivos: grafo.archivos.length,
            aristas: grafo.aristas.length,
            ciclos: grafo.ciclos,
            hotspots: grafo.hotspots.slice(0, 5),
            sha256: grafo.sha256,
            motorActivo: grafo.motorActivo,
          },
          ...(ok ? {} : { error: `Se detectaron ${grafo.ciclos.length} ciclo(s) AST.` }),
        };
      }
      const codigo = typeof ent.codigo === "string" ? ent.codigo : "export const ok = true;";
      const lenguaje = typeof ent.lenguaje === "string" ? ent.lenguaje : "typescript";
      const audit = await auditarCodigoRust({ codigo, lenguaje }, optsRust);
      return {
        ok: audit.seguro,
        resumen: `Auditoría Rust (${audit.motorActivo}): seguro=${audit.seguro}, hallazgos=${audit.hallazgos.length}.`,
        salida: {
          seguro: audit.seguro,
          hallazgos: audit.hallazgos,
          entropiaMaxima: audit.entropiaMaxima,
          sha256: audit.sha256,
        },
        ...(audit.seguro ? {} : { error: `Auditoría detectó ${audit.hallazgos.length} hallazgo(s).` }),
      };
    }

    case "compresor-contexto": {
      const consulta = typeof ent.consulta === "string" ? ent.consulta : nodo.nombre ?? nodo.id;
      const presupuestoTokens =
        typeof ent.presupuestoTokens === "number" && Number.isFinite(ent.presupuestoTokens)
          ? ent.presupuestoTokens
          : 1200;
      const archivos: ArchivoCodigoEntradaRustV3[] = Array.isArray(ent.archivos)
        ? ent.archivos
            .filter(
              (a): a is Record<string, unknown> =>
                Boolean(a && typeof a === "object" && typeof (a as Record<string, unknown>).ruta === "string"),
            )
            .map((a) => ({ ruta: String(a.ruta), contenido: String(a.contenido ?? "") }))
        : [];
      const comp = await comprimirContextoCodigoRust(
        { consulta, presupuestoTokens, archivos },
        optsRust,
      );
      return {
        ok: comp.ok,
        resumen: comp.ok
          ? `Compresor AST (${comp.motorActivo}): ${comp.tokensAntes} -> ${comp.tokensDespues} tokens (${comp.ahorroTokensPct}% ahorro).`
          : comp.error ?? "Compresión de contexto falló.",
        salida: comp.ok
          ? {
              tokensAntes: comp.tokensAntes,
              tokensDespues: comp.tokensDespues,
              ahorroTokensPct: comp.ahorroTokensPct,
              archivosIncluidos: comp.archivosIncluidos,
              simbolosTotalesPreservados: comp.simbolosTotalesPreservados,
              sha256: comp.sha256,
              motorActivo: comp.motorActivo,
            }
          : undefined,
        ...(comp.ok ? {} : { error: comp.error }),
      };
    }

    case "apca-ui": {
      const pares: ParContrasteUiEntradaRustV3[] = Array.isArray(ent.pares)
        ? ent.pares
            .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
            .map((p) => ({
              id: String(p.id ?? ""),
              frente: String(p.frente ?? ""),
              fondo: String(p.fondo ?? ""),
              esGrande: Boolean(p.esGrande),
            }))
        : [{ id: "marfil-obsidiana", frente: "#F6F1EA", fondo: "#120F0D", esGrande: false }];
      const res = await auditarContrasteUiRust({ pares }, optsRust);
      return {
        ok: res.ok,
        resumen: res.ok
          ? `APCA Rust (${res.motorActivo}): ${res.totalAprobados}/${res.totalEvaluados} aprobados (${res.tasaAprobacionPct}%).`
          : res.error ?? "Auditoría APCA falló.",
        salida: res.ok
          ? {
              totalEvaluados: res.totalEvaluados,
              totalAprobados: res.totalAprobados,
              tasaAprobacionPct: res.tasaAprobacionPct,
              sha256: res.sha256,
              motorActivo: res.motorActivo,
            }
          : undefined,
        ...(res.ok ? {} : { error: res.error }),
      };
    }

    case "busqueda-hibrida": {
      const consulta = typeof ent.consulta === "string" ? ent.consulta : nodo.nombre ?? nodo.id;
      const documentos: DocumentoBusquedaRustV3[] = Array.isArray(ent.documentos)
        ? ent.documentos
            .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
            .map((d) => ({
              id: String(d.id ?? ""),
              texto: String(d.texto ?? ""),
              ...(typeof d.peso === "number" ? { peso: d.peso } : {}),
            }))
        : [];
      const topK = typeof ent.topK === "number" ? ent.topK : 5;
      const res = await buscarHibridoRust({ consulta, documentos, topK }, optsRust);
      return {
        ok: res.ok,
        resumen: `Búsqueda híbrida (${res.motorActivo}): ${res.resultados.length} resultado(s) en ${res.latenciaRustUs} µs.`,
        salida: {
          resultados: res.resultados,
          motorActivo: res.motorActivo,
          latenciaRustUs: res.latenciaRustUs,
        },
      };
    }

    case "sandbox": {
      const langRaw = String(ent.lenguaje ?? "javascript").toLowerCase();
      const lenguaje: LenguajePoliglotaV3 =
        langRaw === "python" || langRaw === "sql" ? langRaw : "javascript";
      const archivos: Record<string, string> = {};
      if (ent.archivos && typeof ent.archivos === "object" && !Array.isArray(ent.archivos)) {
        for (const [k, v] of Object.entries(ent.archivos as Record<string, unknown>)) {
          if (typeof v === "string") archivos[k] = v;
        }
      } else if (typeof ent.codigo === "string") {
        const nombreDef =
          lenguaje === "python" ? "main.py" : lenguaje === "sql" ? "consulta.sql" : "index.js";
        archivos[nombreDef] = ent.codigo;
      } else {
        archivos["index.js"] = "globalThis.__ESME_RESULT = 42; console.log(42);";
      }
      const pruebas: PruebaPoliglotaV3[] | undefined = Array.isArray(ent.pruebas)
        ? ent.pruebas
            .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
            .map((p) => ({ nombre: String(p.nombre ?? "test"), codigo: String(p.codigo ?? "") }))
        : undefined;
      const res = await ejecutarEnSandboxPoliglota({
        lenguaje,
        archivos,
        ...(typeof ent.entrada === "string" ? { entrada: ent.entrada } : {}),
        ...(pruebas ? { pruebas } : {}),
        timeoutMs: Math.min(timeoutMs, 5_000),
      });
      return {
        ok: res.ok,
        resumen: `Sandbox ${res.lenguaje} (${res.motor}): ok=${res.ok}, pruebas=${res.pruebasPasadas}/${res.pruebasCorridas}.`,
        salida: {
          motor: res.motor,
          stdout: res.stdout,
          pruebasPasadas: res.pruebasPasadas,
          pruebasCorridas: res.pruebasCorridas,
          reciboSha256: res.reciboSha256,
        },
        ...(res.ok ? {} : { error: res.error ?? res.stderr ?? "Ejecución en sandbox fallida." }),
      };
    }

    case "torneo-nube": {
      if (Array.isArray(ent.participantes)) {
        const participantes: ParticipanteTorneoEntradaRustV3[] = ent.participantes
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
          .map((p) => ({
            id: String(p.id ?? ""),
            casa: String(p.casa ?? "nube"),
            pruebasPasadas: Number(p.pruebasPasadas ?? 0),
            pruebasTotales: Number(p.pruebasTotales ?? 0),
            calidad: Number(p.calidad ?? 0),
            latenciaMs: Number(p.latenciaMs ?? 100),
            costeUsd: Number(p.costeUsd ?? 0),
            seguro: Boolean(p.seguro),
          }));
        const comparaciones: ComparacionTorneoEntradaRustV3[] | undefined = Array.isArray(
          ent.comparaciones,
        )
          ? ent.comparaciones
              .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
              .map((c) => ({
                ganadorId: String(c.ganadorId ?? ""),
                perdedorId: String(c.perdedorId ?? ""),
                ...(typeof c.peso === "number" ? { peso: c.peso } : {}),
              }))
          : undefined;
        const torneo = await evaluarTorneoVerificadoRust(
          { participantes, comparaciones },
          optsRust,
        );
        return {
          ok: torneo.ganadorId !== null,
          resumen: `Torneo Rust (${torneo.motorActivo}): ganador=${torneo.ganadorId ?? "ninguno"}, consenso=${torneo.consensoPct}%.`,
          salida: {
            ganadorId: torneo.ganadorId,
            consensoPct: torneo.consensoPct,
            ranking: torneo.ranking,
            sha256: torneo.sha256,
          },
          ...(torneo.ganadorId !== null ? {} : { error: "Ningún participante seguro elegible." }),
        };
      }
      const pregunta =
        typeof ent.pregunta === "string" && ent.pregunta.trim().length > 0
          ? ent.pregunta
          : nodo.nombre ?? "Calcula margen neto seguro ante división por cero";
      const langRaw = String(ent.lenguaje ?? "python").toLowerCase();
      const lenguaje: LenguajePoliglotaV3 =
        langRaw === "javascript" || langRaw === "sql" ? langRaw : "python";
      const resTorneo = await ejecutarTorneoMultimodeloNube(
        { pregunta, lenguaje },
        {
          env: deps.env,
          fetchImpl: deps.fetchImpl,
          playbookAce: deps.playbookAce,
          opcionesRust: optsRust,
          tokenOculto: tokenPrincipal,
        },
      );
      return {
        ok: resTorneo.ok,
        resumen: `Torneo Nube 0-GPU: ganador=${resTorneo.ganadorId ?? "ninguno"}, consenso=${resTorneo.consensoPct}%.`,
        salida: {
          ganadorId: resTorneo.ganadorId ?? null,
          consensoPct: resTorneo.consensoPct,
          sinGpuLocal: resTorneo.sinGpuLocal,
          reciboSha256: resTorneo.reciboSha256,
        },
        ...(resTorneo.ok ? {} : { error: "Torneo nube no encontró ganador verificado." }),
      };
    }

    case "swe": {
      const objetivo =
        typeof ent.objetivo === "string" && ent.objetivo.trim().length > 0
          ? ent.objetivo
          : nodo.nombre ?? "Reparar función preservando seguridad";
      const lenguaje: LenguajeSweV3 = ent.lenguaje === "javascript" ? "javascript" : "python";
      const archivos: ArchivoProyectoSweV3[] = Array.isArray(ent.archivos)
        ? ent.archivos
            .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
            .map((a) => ({ ruta: String(a.ruta ?? ""), contenido: String(a.contenido ?? "") }))
        : [];
      const pruebas: PruebaPoliglotaV3[] = Array.isArray(ent.pruebas)
        ? ent.pruebas
            .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
            .map((p) => ({ nombre: String(p.nombre ?? "test"), codigo: String(p.codigo ?? "") }))
        : [];
      const resSwe = await ejecutarAgenteSweAutonomo(
        {
          objetivo,
          lenguaje,
          archivos,
          pruebas,
          permitirNube: false,
        },
        {
          playbookAce: deps.playbookAce,
          opcionesRust: optsRust,
          fetchImpl: deps.fetchImpl,
          env: deps.env,
          tokenOculto: tokenPrincipal,
        },
      );
      return {
        ok: resSwe.ok,
        resumen: `SWE Autónomo: ok=${resSwe.ok}, pruebas=${resSwe.verificacionDespues.pruebasPasadas}/${resSwe.verificacionDespues.pruebasTotales}.`,
        salida: {
          ok: resSwe.ok,
          archivosModificados: resSwe.parcheGanador?.archivos.map((a) => a.ruta) ?? [],
          manifiestoSha256: resSwe.manifiestoSha256,
          sinGpuLocal: resSwe.sinGpuLocal,
        },
        ...(resSwe.ok
          ? {}
          : { error: resSwe.verificacionDespues.error ?? "Agente SWE no encontró parche verificado." }),
      };
    }

    default:
      return {
        ok: false,
        resumen: `Motor DAG no soportado: '${String(nodo.motor)}'.`,
        error: `Motor DAG no soportado: '${String(nodo.motor)}'.`,
      };
  }
}

async function ejecutarConTimeoutYAbort(
  fn: () => Promise<SalidaEjecucionNodoDagV3>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ readonly resultado: SalidaEjecucionNodoDagV3; readonly abortado: boolean }> {
  if (signal?.aborted) {
    return {
      resultado: { ok: false, resumen: "Nodo cancelado por AbortSignal.", error: "Cancelado por AbortSignal." },
      abortado: true,
    };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    const carrera = await Promise.race<{
      readonly tipo: "ok" | "abort" | "timeout";
      readonly res?: SalidaEjecucionNodoDagV3;
    }>([
      fn().then((res) => ({ tipo: "ok" as const, res })),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ tipo: "timeout" as const }), timeoutMs);
      }),
      ...(signal
        ? [
            new Promise<{ readonly tipo: "abort" }>((resolve) => {
              onAbort = () => resolve({ tipo: "abort" as const });
              signal.addEventListener("abort", onAbort, { once: true });
            }),
          ]
        : []),
    ]);

    if (carrera.tipo === "abort") {
      return {
        resultado: { ok: false, resumen: "Nodo cancelado por AbortSignal.", error: "Cancelado por AbortSignal." },
        abortado: true,
      };
    }
    if (carrera.tipo === "timeout") {
      return {
        resultado: {
          ok: false,
          resumen: `Timeout (${timeoutMs} ms) excedido en nodo DAG.`,
          error: `Timeout (${timeoutMs} ms) excedido en nodo DAG.`,
        },
        abortado: false,
      };
    }
    return {
      resultado: carrera.res ?? { ok: false, resumen: "Sin salida de nodo.", error: "Sin salida." },
      abortado: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      resultado: { ok: false, resumen: `Excepción en nodo: ${msg}`, error: msg },
      abortado: Boolean(signal?.aborted),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * Planifica el DAG en `esme-nucleo-rs` (`planificarDagParaleloRust`), rechaza fail-closed ciclos o colisiones
 * de escritura en oleadas paralelas y despacha cada oleada con paralelismo real (`Promise.all`) y `AbortSignal`
 * sobre los motores verificables reales de Esme (estrictamente `sinGpuLocal: true`).
 */
export async function ejecutarPlanDagParalelo(
  req: SolicitudOrquestadorDagV3,
  deps: DependenciasOrquestadorDagV3 = {},
): Promise<ResultadoOrquestadorDagV3> {
  const ahoraDate = deps.ahora ?? (() => new Date());
  const tInicio = ahoraDate().getTime();
  const env = deps.env ?? {};
  const secretos: (string | undefined)[] = [
    req.tokenOculto,
    ...(req.tokensOcultos ?? []),
    deps.tokenOculto,
    ...(deps.tokensOcultos ?? []),
    env.ANTHROPIC_API_KEY,
    env.GEMINI_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.OPENAI_API_KEY,
    env.OPENROUTER_API_KEY,
  ];
  const tokenPrincipal = req.tokenOculto ?? deps.tokenOculto;
  const titulo = sanearTextoDag(
    typeof req?.titulo === "string" && req.titulo.trim().length > 0
      ? req.titulo.trim().slice(0, 140)
      : "Plan DAG Paralelo Verificado",
    secretos,
  );

  const emitir = (ev: Omit<EventoOrquestadorDagV3, "marcaTiempoIso">): void => {
    if (!deps.onEvento) return;
    try {
      deps.onEvento({
        ...ev,
        ...(ev.nodoId !== undefined ? { nodoId: sanearTextoDag(ev.nodoId, secretos) } : {}),
        ...(ev.motor !== undefined ? { motor: sanearTextoDag(ev.motor, secretos) } : {}),
        ...(ev.resumen !== undefined ? { resumen: sanearTextoDag(ev.resumen, secretos) } : {}),
        ...(ev.motivo !== undefined ? { motivo: sanearTextoDag(ev.motivo, secretos) } : {}),
        marcaTiempoIso: ahoraDate().toISOString(),
      });
    } catch {
      // callback de observabilidad jamás tumba el orquestador
    }
  };

  const construirFalloTemprano = async (
    motivo: string,
    planBase?: ResultadoPlanificarDagRustV3,
  ): Promise<ResultadoOrquestadorDagV3> => {
    const errLimpio = sanearTextoDag(motivo, secretos);
    const duracionRealMs = Math.max(1, ahoraDate().getTime() - tInicio);
    const plan: ResultadoPlanificarDagRustV3 = planBase
      ? sanearPlanDag(planBase, secretos)
      : {
          ok: false,
          oleadas: [],
          ordenTopologico: [],
          nodos: [],
          rutaCritica: [],
          duracionCriticaMs: 0,
          duracionSecuencialMs: 0,
          factorAceleracion: 1,
          conflictosEscritura: [],
          conflictosResueltos: [],
          sha256: (await sha256Rust(`dag-error:${errLimpio}`, deps.opcionesRust)).sha256,
          motorActivo: "ts-respaldo",
          modoConexion: "ts-respaldo",
          latenciaRustUs: 1,
          error: errLimpio,
        };
    emitir({ tipo: "fin_plan", ok: false, duracionMs: duracionRealMs, motivo: errLimpio });
    const recibo = await sha256Rust(
      JSON.stringify({ ok: false, version: VERSION_ORQUESTADOR_DAG_V3, titulo, error: errLimpio, planSha: plan.sha256 }),
      deps.opcionesRust,
    );
    return {
      ok: false,
      version: VERSION_ORQUESTADOR_DAG_V3,
      sinGpuLocal: true,
      politicaHardware: "cero-gpu-local",
      titulo,
      plan,
      resultadosPorNodo: [],
      oleadasEjecutadas: 0,
      nodosExitosos: 0,
      nodosFallidos: 0,
      abortado: Boolean(req?.signal?.aborted),
      duracionRealMs,
      sumaDuracionesNodosMs: 0,
      factorAceleracionReal: 1,
      motorPlanificador: plan.motorActivo,
      modoConexionRust: plan.modoConexion,
      reciboSha256: recibo.sha256,
      error: errLimpio,
    };
  };

  if (!req || !Array.isArray(req.tareas) || req.tareas.length === 0) {
    return construirFalloTemprano("Debes proporcionar al menos 1 tarea en `tareas`.");
  }

  // Validación fail-closed de motores permitidos y política estricta 0 GPU local ANTES de planificar o ejecutar
  const mapaNodos = new Map<string, NodoEntradaOrquestadorDagV3>();
  for (let i = 0; i < req.tareas.length; i++) {
    const t = req.tareas[i];
    if (!t || typeof t !== "object" || typeof t.id !== "string") {
      return construirFalloTemprano(`Tarea en índice ${i} malformada.`);
    }
    if (!CONJUNTO_MOTORES_DAG.has(String(t.motor ?? ""))) {
      return construirFalloTemprano(
        `Motor '${String(t.motor ?? "")}' no autorizado en tarea '${t.id}'. Permitidos: ${MOTORES_DAG_SOPORTADOS_V3.join(", ")}.`,
      );
    }
    const errGpu = validarPoliticaCeroGpuEnNodo(t);
    if (errGpu) {
      return construirFalloTemprano(errGpu);
    }
    mapaNodos.set(t.id, t);
  }

  // Paso 1: Planificación topológica Kahn + CPM + detección de colisiones en `esme-nucleo-rs`
  const plan = await planificarDagParaleloRust(
    {
      tareas: req.tareas.map((t) => ({
        id: t.id,
        nombre: t.nombre ?? t.id,
        dependencias: t.dependencias ?? [],
        archivosEscritura: t.archivosEscritura ?? [],
        duracionEstimadaMs: t.duracionEstimadaMs ?? 100,
        ...(t.casa ? { casa: t.casa } : {}),
      })),
      permitirAutoSerializarConflictos: req.permitirAutoSerializarConflictos === true,
    },
    deps.opcionesRust,
  );

  if (!plan.ok) {
    return construirFalloTemprano(
      plan.error ?? "Planificación DAG rechazada fail-closed (ciclo o colisión de escritura).",
      plan,
    );
  }

  const totalOleadas = plan.oleadas.length;
  emitir({
    tipo: "inicio_plan",
    totalOleadas,
    resumen: `Plan DAG listo (${plan.motorActivo}): ${plan.ordenTopologico.length} nodos en ${totalOleadas} oleada(s), ruta crítica ${plan.rutaCritica.join(" -> ")}.`,
  });

  const infoNodoPlan = new Map(plan.nodos.map((n) => [n.id, n]));
  const timeoutPorNodoMs = acotarTimeoutNodoMs(req.timeoutPorNodoMs);
  const continuarAnteFallo = req.continuarAnteFallo === true;
  const resultadosMap: Record<string, ResultadoNodoDagEjecutadoV3> = {};
  const resultadosLista: ResultadoNodoDagEjecutadoV3[] = [];
  let oleadasEjecutadas = 0;
  let abortado = false;
  let detenerPorFallo = false;

  // Paso 2: Despacho paralelo real por oleadas con `Promise.all` y `AbortSignal`
  for (let w = 0; w < plan.oleadas.length; w++) {
    if (req.signal?.aborted) {
      abortado = true;
      break;
    }
    if (detenerPorFallo && !continuarAnteFallo) {
      break;
    }

    const idsOleada = plan.oleadas[w]!;
    emitir({
      tipo: "inicio_oleada",
      oleada: w,
      totalOleadas,
      resumen: `Oleada ${w + 1}/${totalOleadas} (${idsOleada.length} nodo(s) en paralelo): ${idsOleada.join(", ")}`,
    });

    const resultadosOleada = await Promise.all(
      idsOleada.map(async (id): Promise<ResultadoNodoDagEjecutadoV3> => {
        const nodo = mapaNodos.get(id)!;
        const metaPlan = infoNodoPlan.get(id);
        const enRutaCritica = metaPlan?.enRutaCritica === true;
        const tNodo = ahoraDate().getTime();

        emitir({
          tipo: "nodo_inicio",
          oleada: w,
          nodoId: id,
          motor: String(nodo.motor),
        });

        const ctx: ContextoEjecucionNodoDagV3 = {
          oleada: w,
          enRutaCritica,
          signal: req.signal,
          resultadosPrevios: { ...resultadosMap },
        };

        const { resultado, abortado: nodoAbortado } = await ejecutarConTimeoutYAbort(
          () =>
            deps.ejecutorPersonalizado
              ? deps.ejecutorPersonalizado(nodo, ctx)
              : ejecutarMotorRealNodo(nodo, deps, timeoutPorNodoMs, tokenPrincipal),
          timeoutPorNodoMs,
          req.signal,
        );

        const duracionMs = Math.max(1, ahoraDate().getTime() - tNodo);
        const resumenSaneado = sanearTextoDag(resultado.resumen, secretos);
        const errorSaneado =
          resultado.error !== undefined ? sanearTextoDag(resultado.error, secretos) : undefined;
        const salidaSaneada =
          resultado.salida !== undefined ? sanearValorProfundo(resultado.salida, secretos) : undefined;

        const idSaneado = sanearTextoDag(id, secretos);
        const registro: ResultadoNodoDagEjecutadoV3 = {
          id: idSaneado,
          nombre: sanearTextoDag(nodo.nombre ?? id, secretos),
          motor: String(nodo.motor),
          oleada: w,
          ok: resultado.ok && !nodoAbortado,
          enRutaCritica,
          duracionMs,
          resumen: resumenSaneado,
          ...(salidaSaneada !== undefined ? { salida: salidaSaneada } : {}),
          ...(errorSaneado ? { error: errorSaneado } : {}),
          ...(nodoAbortado ? { abortado: true } : {}),
        };

        emitir({
          tipo: "nodo_fin",
          oleada: w,
          nodoId: idSaneado,
          motor: String(nodo.motor),
          ok: registro.ok,
          duracionMs,
          resumen: resumenSaneado,
          ...(errorSaneado ? { motivo: errorSaneado } : {}),
        });

        return registro;
      }),
    );

    oleadasEjecutadas += 1;
    for (const r of resultadosOleada) {
      resultadosMap[r.id] = r;
      resultadosLista.push(r);
      if (r.abortado) abortado = true;
      if (!r.ok) detenerPorFallo = true;
    }
  }

  const nodosExitosos = resultadosLista.filter((r) => r.ok).length;
  const nodosFallidos = resultadosLista.filter((r) => !r.ok).length;
  const duracionRealMs = Math.max(1, ahoraDate().getTime() - tInicio);
  const sumaDuracionesNodosMs = resultadosLista.reduce((acc, r) => acc + r.duracionMs, 0);
  const factorAceleracionReal =
    sumaDuracionesNodosMs > 0
      ? Math.round((sumaDuracionesNodosMs / duracionRealMs) * 100) / 100
      : 1;
  const ok =
    !abortado &&
    nodosFallidos === 0 &&
    nodosExitosos === plan.ordenTopologico.length;
  const errorFinal = abortado
    ? "Ejecución DAG cancelada por AbortSignal."
    : !ok
      ? sanearTextoDag(
          resultadosLista.find((r) => !r.ok)?.error ??
            `Fallaron ${nodosFallidos} de ${plan.ordenTopologico.length} nodos.`,
          secretos,
        )
      : undefined;

  emitir({
    tipo: "fin_plan",
    ok,
    duracionMs: duracionRealMs,
    resumen: `DAG ${ok ? "completado" : "detenido"}: ${nodosExitosos}/${plan.ordenTopologico.length} nodos OK en ${duracionRealMs} ms (speedup ${factorAceleracionReal}x).`,
    ...(errorFinal ? { motivo: errorFinal } : {}),
  });

  const planSaneado = sanearPlanDag(plan, secretos);

  const recibo = await sha256Rust(
    JSON.stringify({
      ok,
      version: VERSION_ORQUESTADOR_DAG_V3,
      titulo,
      planSha: planSaneado.sha256,
      oleadasEjecutadas,
      nodos: resultadosLista.map((r) => ({ id: r.id, oleada: r.oleada, ok: r.ok, motor: r.motor })),
      abortado,
    }),
    deps.opcionesRust,
  );

  return {
    ok,
    version: VERSION_ORQUESTADOR_DAG_V3,
    sinGpuLocal: true,
    politicaHardware: "cero-gpu-local",
    titulo,
    plan: planSaneado,
    resultadosPorNodo: resultadosLista,
    oleadasEjecutadas,
    nodosExitosos,
    nodosFallidos,
    abortado,
    duracionRealMs,
    sumaDuracionesNodosMs,
    factorAceleracionReal,
    motorPlanificador: plan.motorActivo,
    modoConexionRust: plan.modoConexion,
    reciboSha256: recibo.sha256,
    ...(errorFinal ? { error: errorFinal } : {}),
  };
}

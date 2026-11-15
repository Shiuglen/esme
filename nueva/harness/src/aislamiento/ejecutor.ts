// Ejecutor de órdenes: el único camino por el que una herramienta de shell (la falsa y la de pi) ejecuta algo.
// Garantiza: sin perfil explícito corre en `escritura-en-copia` (aislado), nunca en `completo`; con un perfil
// aislado y sin aislamiento disponible, no se ejecuta (lo dice en el resultado).
import type { ContextoEjecucion, ResultadoHerramienta } from "../contratos/index.js";
import { AislamientoBwrap } from "./bwrap.js";
import type { Aislamiento, OpcionesOrden, ResultadoOrden } from "./tipos.js";

export type ConfigEjecutor = {
  readonly aislamiento?: Aislamiento;
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly zocalos?: readonly string[];
  /** Rutas que deben verse en solo lectura (el .git real de un worktree). Calcúlalas al crear la copia. */
  readonly soloLectura?: readonly string[];
  readonly entorno?: NodeJS.ProcessEnv;
  readonly plazoMs?: number;
  readonly topeSalida?: number;
};

export type ExtraEjecucion = { readonly plazoMs?: number; readonly alDato?: (t: Buffer) => void };

export type EjecutorOrden = (
  orden: string,
  ctx: Pick<ContextoEjecucion, "carpeta" | "senal" | "perfil" | "red">,
  extra?: ExtraEjecucion,
) => Promise<ResultadoOrden>;

export function crearEjecutorOrden(c: ConfigEjecutor = {}): EjecutorOrden {
  const aislamiento = c.aislamiento ?? new AislamientoBwrap();
  return (orden, ctx, extra = {}) => {
    const o: OpcionesOrden = {
      carpeta: ctx.carpeta, red: ctx.red === true, senal: ctx.senal,
      plazoMs: extra.plazoMs ?? c.plazoMs, topeSalida: c.topeSalida,
      home: c.home, secretos: c.secretos, zocalos: c.zocalos, soloLectura: c.soloLectura, entorno: c.entorno,
      alDato: extra.alDato,
    };
    return aislamiento.ejecutar(orden, ctx.perfil ?? "escritura-en-copia", o);
  };
}

/** Resultado de una orden como lo ve el modelo: la salida y una línea final que dice cómo acabó. */
export function formatearResultado(r: ResultadoOrden): ResultadoHerramienta {
  if (r.noEjecutada) return { ok: false, salida: `no se ejecutó: ${r.noEjecutada}` };
  let s = r.salida;
  const nota = (t: string) => { s += `${s && !s.endsWith("\n") ? "\n" : ""}[${t}]`; };
  if (r.vencio) nota(`vencido el plazo (${Math.round(r.ms / 1000)} s): se mató el árbol de procesos`);
  else if (r.abortado) nota("orden abortada: se mató el árbol de procesos");
  else if (r.truncada) nota("salida cortada en el tope: se mató la orden");
  else if (r.codigo !== 0) nota(`código de salida ${r.codigo ?? "?"}${r.senal ? ` (señal ${r.senal})` : ""}`);
  if (r.aislado && /Read-only file system|EROFS/.test(r.salida)) nota("el aislamiento bloqueó una escritura fuera de la copia");
  return { ok: !r.vencio && !r.abortado && !r.truncada && r.codigo === 0, salida: s || "(sin salida)" };
}

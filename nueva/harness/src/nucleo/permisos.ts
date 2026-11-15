// Evalúa una llamada a herramienta con la política y, si pregunta, resuelve la aprobación POR EL FLUJO DE EVENTOS:
// emite `aprobacion-pedida`, espera la respuesta y emite `aprobacion-respondida`. Lo comparten el bucle propio y el de pi.
// Garantiza: falla cerrado. Sin aprobador, con plazo vencido, con la señal abortada, con un aprobador que lanza o con una
// respuesta no ofrecida, el resultado es «denegar». «Permitir siempre este prefijo» solo se recuerda si se ofreció.
import type {
  Aprobador, Decision, Evento, Herramienta, Politica, PeticionAprobacion, RespuestaAprobacion, ResultadoAprobacion,
} from "../contratos/index.js";
import type { PuertoGanchos } from "../ganchos/ganchos.js";
import type { fabricaEventos } from "./eventos.js";

export const PLAZO_APROBACION_POR_DEFECTO_MS = 120_000;

export type DependenciasPermisos = {
  readonly politica: Politica;
  readonly aprobador?: Aprobador;
  /** Forma antigua: sí o no. Si no hay `aprobador`, se usa esta. Por defecto, se niega. */
  readonly aprobar?: (pedido: { idLlamada: string; herramienta: string; motivo: string }) => Promise<boolean>;
  readonly plazoAprobacionMs?: number;
  /** Ganchos del ciclo de vida: el de `permiso-pedido` puede denegar o (los de la persona) aprobar antes de preguntar. */
  readonly ganchos?: PuertoGanchos;
};

export type ResultadoPermiso = { readonly decision: Decision; readonly por: "politica" | "persona" };

export const aprobadorDeFuncion = (f: NonNullable<DependenciasPermisos["aprobar"]>): Aprobador => ({
  async pedir(p): Promise<ResultadoAprobacion> {
    return { respuesta: (await f({ idLlamada: p.idLlamada, herramienta: p.herramienta, motivo: p.motivo })) ? "permitir-una-vez" : "denegar" };
  },
});

type Origen = "persona" | "plazo" | "abortado" | "error";
type Esperada = { respuesta: RespuestaAprobacion; origen: Origen; razon?: string };

async function esperar(aprobador: Aprobador | undefined, p: PeticionAprobacion, senal: AbortSignal, plazoMs: number): Promise<Esperada> {
  if (!aprobador) return { respuesta: "denegar", origen: "error", razon: "no hay a quién preguntar (falla cerrado)" };
  if (senal.aborted) return { respuesta: "denegar", origen: "abortado", razon: "tarea cancelada" };
  const ctrl = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let alAbortar: (() => void) | undefined;
  const plazo = new Promise<Esperada>((res) => { timer = setTimeout(() => res({ respuesta: "denegar", origen: "plazo", razon: `venció el plazo de ${Math.round(plazoMs / 1000)} s sin respuesta` }), plazoMs); });
  const abortada = new Promise<Esperada>((res) => { alAbortar = () => res({ respuesta: "denegar", origen: "abortado", razon: "tarea cancelada" }); senal.addEventListener("abort", alAbortar, { once: true }); });
  const real = Promise.resolve()
    .then(() => aprobador.pedir(p, ctrl.signal))
    .then((r): Esperada => {
      if (!p.respuestasPosibles.includes(r?.respuesta)) return { respuesta: "denegar", origen: "error", razon: `respuesta no ofrecida: ${String(r?.respuesta)}` };
      return { respuesta: r.respuesta, origen: "persona", ...(r.razon ? { razon: r.razon } : {}) };
    }, (e: unknown): Esperada => ({ respuesta: "denegar", origen: "error", razon: `el aprobador falló: ${(e as Error).message}` }));
  const r = await Promise.race([real, plazo, abortada]);
  clearTimeout(timer);
  if (alAbortar) senal.removeEventListener("abort", alAbortar);
  ctrl.abort();
  return r;
}

export async function* evaluarPermiso(
  deps: DependenciasPermisos,
  h: Herramienta<Record<string, unknown>>,
  args: Record<string, unknown>,
  idLlamada: string,
  ctx: { carpeta: string; turno: number },
  ev: ReturnType<typeof fabricaEventos>,
  senal: AbortSignal,
  rutas: readonly string[],
  /** Un gancho pidió preguntar aunque la política permita: motivo. */
  forzarPregunta?: string,
): AsyncGenerator<Evento, ResultadoPermiso> {
  const orden = h.orden?.(args);
  let decision = await deps.politica.decidir(
    { herramienta: h.nombre, efectos: h.efectos, rutas, parametros: args, ...(orden !== undefined ? { orden } : {}) },
    ctx,
  );
  let por: "politica" | "persona" = "politica";
  if (forzarPregunta && decision.accion === "permitir") decision = { ...decision, accion: "preguntar", motivo: forzarPregunta };
  if (decision.accion === "preguntar" && deps.ganchos) {
    const g = await deps.ganchos.ejecutar("permiso-pedido", { herramienta: h.nombre, parametros: args, ...(orden !== undefined ? { orden } : {}), motivo: decision.motivo });
    if (g.accion === "denegar") decision = { ...decision, accion: "denegar", motivo: g.motivo ?? "denegado por un gancho" };
    else if (g.explicito) decision = { ...decision, accion: "permitir", motivo: `aprobado por un gancho de la persona${g.gancho ? ` («${g.gancho}»)` : ""}` };
  }
  if (decision.accion === "preguntar") {
    const plazoMs = deps.plazoAprobacionMs ?? PLAZO_APROBACION_POR_DEFECTO_MS;
    yield ev({ tipo: "permiso.pedido", idLlamada, herramienta: h.nombre, motivo: decision.motivo });
    const aprobador = deps.aprobador ?? (deps.aprobar ? aprobadorDeFuncion(deps.aprobar) : undefined);
    const peticion: PeticionAprobacion = {
      id: aprobador?.idUnico?.(`ap-${idLlamada}`) ?? `ap-${idLlamada}`, idLlamada, herramienta: h.nombre, parametros: args, ...(orden !== undefined ? { orden } : {}),
      motivo: decision.motivo, perfil: decision.perfil, red: decision.red === true,
      ...(decision.prefijo ? { prefijo: decision.prefijo } : {}),
      respuestasPosibles: decision.prefijo ? ["permitir-una-vez", "permitir-prefijo", "denegar"] : ["permitir-una-vez", "denegar"],
      vence: Date.now() + plazoMs,
    };
    yield ev({
      tipo: "aprobacion-pedida", id: peticion.id, idLlamada, herramienta: h.nombre, parametros: args, ...(orden !== undefined ? { orden } : {}),
      motivo: peticion.motivo, perfil: peticion.perfil, red: peticion.red, ...(peticion.prefijo ? { prefijo: peticion.prefijo } : {}),
      respuestasPosibles: peticion.respuestasPosibles, vence: peticion.vence,
    });
    const r = await esperar(aprobador, peticion, senal, plazoMs);
    yield ev({ tipo: "aprobacion-respondida", id: peticion.id, idLlamada, respuesta: r.respuesta, origen: r.origen, ...(r.razon ? { razon: r.razon } : {}) });
    por = "persona";
    if (r.respuesta === "denegar") {
      decision = { ...decision, accion: "denegar", motivo: `no aprobado${r.razon ? `: ${r.razon}` : ""}` };
    } else {
      if (r.respuesta === "permitir-prefijo" && peticion.prefijo) deps.politica.recordar?.({ prefijo: peticion.prefijo, accion: "permitir", ...(peticion.red ? { red: true } : {}) });
      decision = { ...decision, accion: "permitir", motivo: "aprobado por la persona" };
    }
  }
  yield ev({ tipo: "permiso.decision", idLlamada, herramienta: h.nombre, decision, resueltoPor: por });
  return { decision, por };
}

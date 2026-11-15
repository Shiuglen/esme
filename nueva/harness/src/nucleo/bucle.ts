// Bucle mínimo PROPIO que une los contratos. Sin dependencias.
// Un «turno» = una tarea del usuario hasta la respuesta final (puede incluir varias llamadas al modelo).
// Garantiza: el flujo termina siempre con `coste.turno`, `sesion.punto` y `recibo`;
// una llamada sin decisión explícita de la política se deniega; una herramienta que lanza se convierte en resultado de error.
import type {
  ColaRumbo, CorreccionDeRecibo, Rumbo,
  Coste, Decision, Evento, Herramienta, LlamadaModelo, MensajeModelo, Proveedor, Recibo, ResultadoTurno, Sesion, Uso,
} from "../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../contratos/index.js";
import type { PuertoGanchos } from "../ganchos/ganchos.js";
import { estimarFichas } from "./compactar.js";
import { fabricaEventos, siguienteTurno } from "./eventos.js";
import { evaluarPermiso, type DependenciasPermisos } from "./permisos.js";
import { clasificarError, dormirCancelable, type OpcionesReintento } from "./reintentos.js";

export type DependenciasBucle = DependenciasPermisos & {
  readonly proveedor: Proveedor;
  readonly modelo: string;
  readonly herramientas: readonly Herramienta<never>[];
  readonly sesion: Sesion;
  /** Carpeta donde trabajan las herramientas (la copia aislada en uso real). */
  readonly carpeta: string;
  readonly sistema?: string;
  readonly maxVueltas?: number;
  /** Lo que la persona dice con la tarea en marcha (se recoge entre herramientas). */
  readonly rumbo?: ColaRumbo;
  readonly reintentos?: OpcionesReintento;
  /** Paso 6: herramientas que cambian entre llamadas al modelo (MCP diferidas). Si está, manda sobre `herramientas` y el recibo trae el gasto. */
  readonly herramientasVisibles?: () => readonly Herramienta<never>[];
  /** Fichas por llamada que no se envían (diferidas o excluidas): suman en `fichasAhorradas` del recibo. */
  readonly fichasAhorradasPorLlamada?: () => number;
  /** Paso 7: ganchos del ciclo de vida. */
  readonly ganchos?: PuertoGanchos;
};

export async function* ejecutarTurno(
  deps: DependenciasBucle,
  tarea: string,
  senal: AbortSignal = new AbortController().signal,
): AsyncGenerator<Evento, Recibo> {
  const turno = siguienteTurno();
  const ev = fabricaEventos(deps.sesion, turno);

  const visibles = (): readonly Herramienta<never>[] => deps.herramientasVisibles?.() ?? deps.herramientas;
  const gasto = new Map<string, { fichas: number; enviada: number; usos: number }>();
  let fichasAhorradas = 0;
  const maxVueltas = deps.maxVueltas ?? 12;
  let coste: Coste = COSTE_CERO;
  let uso: Uso = USO_CERO;
  let llamadasAlModelo = 0;
  let denegaciones = 0;
  const usadas: string[] = [];
  let textoFinal = "";
  let resultado: ResultadoTurno = "completado";
  let error: string | undefined;
  let pasos = 0; // herramientas resueltas hasta ahora
  const correcciones: CorreccionDeRecibo[] = [];
  let reintentos = 0;
  let costeReintentos = 0;
  const maxReintentos = deps.reintentos?.maximo ?? 3;
  const esperaBase = deps.reintentos?.esperaBaseMs ?? 1000;
  const esperaMax = deps.reintentos?.esperaMaxMs ?? 30_000;
  function* entregar(items: readonly Rumbo[]): Generator<Evento> {
    for (const x of items) {
      deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: x.texto } });
      correcciones.push({ id: x.id, paso: pasos, texto: x.texto });
      yield ev({ tipo: "rumbo.entregado", id: x.id, texto: x.texto, paso: pasos });
    }
  }

  yield ev({ tipo: "turno.inicio", tarea, modelo: deps.modelo });
  deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: tarea } });
  const g0 = deps.ganchos ? await deps.ganchos.ejecutar("turno-inicio", { tarea, turno }) : undefined;
  const vetado = g0?.accion === "denegar" ? (g0.motivo ?? "denegado por un gancho") : undefined;
  if (vetado) { resultado = "denegado"; error = `turno bloqueado por un gancho: ${vetado}`; }

  for (let vuelta = 0; !vetado; vuelta++) {
    if (senal.aborted) { resultado = "cancelado"; break; }
    if (vuelta >= maxVueltas) { resultado = "error"; error = `más de ${maxVueltas} vueltas al modelo`; break; }

    const mensajes: MensajeModelo[] = mensajesParaModelo(deps.sesion);
    let texto = "";
    const llamadas: LlamadaModelo[] = [];
    let razon: string = "error";
    let errorProv: string | undefined;
    for (let intento = 1; ; intento++) {
      texto = "";
      llamadas.length = 0;
      razon = "error";
      errorProv = undefined;
      llamadasAlModelo++;
      const enviadas = visibles();
      if (deps.herramientasVisibles) {
        for (const h of enviadas) {
          const x = gasto.get(h.nombre) ?? { fichas: estimarFichas(JSON.stringify({ name: h.nombre, description: h.descripcion, parameters: h.parametros })), enviada: 0, usos: 0 };
          x.enviada++;
          gasto.set(h.nombre, x);
        }
        fichasAhorradas += deps.fichasAhorradasPorLlamada?.() ?? 0;
      }
      let costeIntento = 0;
      for await (const e of deps.proveedor.transmitir(
        {
          modelo: deps.modelo,
          sistema: deps.sistema,
          mensajes,
          herramientas: enviadas.map((h) => ({ nombre: h.nombre, descripcion: h.descripcion, parametros: h.parametros })),
        },
        senal,
      )) {
        if (e.tipo === "texto") texto += e.delta;
        else if (e.tipo === "llamada") llamadas.push(e.llamada);
        else {
          razon = e.razon;
          errorProv = e.error;
          costeIntento = e.coste.total;
          coste = { moneda: "USD", total: coste.total + e.coste.total };
          uso = {
            entrada: uso.entrada + e.uso.entrada, salida: uso.salida + e.uso.salida,
            cacheLeida: uso.cacheLeida + e.uso.cacheLeida, cacheEscrita: uso.cacheEscrita + e.uso.cacheEscrita,
          };
          deps.sesion.anadir({ tipo: "uso", uso: e.uso, coste: e.coste });
        }
      }
      if (razon !== "error") break;
      const clase = clasificarError(errorProv);
      if (clase === "cuota") { yield ev({ tipo: "modelo.corte", clase: "cuota", error: errorProv ?? "", relevo: true }); break; }
      if ((clase !== "red" && clase !== "limite") || intento > maxReintentos || senal.aborted) break;
      const esperaMs = Math.min(esperaBase * 2 ** (intento - 1), esperaMax);
      reintentos++;
      costeReintentos += costeIntento;
      yield ev({ tipo: "modelo.reintento", intento, maximo: maxReintentos, esperaMs, clase, error: errorProv ?? "", coste: { moneda: "USD", total: costeIntento } });
      if (await dormirCancelable(esperaMs, senal)) { razon = "cancelado"; break; }
    }
    if (razon === "cancelado") { resultado = "cancelado"; break; }
    if (razon === "error") { resultado = "error"; error = errorProv ?? "error del proveedor"; break; }

    deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "asistente", texto, llamadas } });
    if (texto) { textoFinal = texto; yield ev({ tipo: "modelo.texto", texto }); }
    if (llamadas.length === 0) {
      const r = deps.rumbo?.tomar() ?? []; // la persona dijo algo justo al final: no se da la tarea por acabada
      if (r.length === 0) break;
      yield* entregar(r);
      continue;
    }

    for (const ll of llamadas) {
      yield ev({ tipo: "herramienta.llamada", idLlamada: ll.id, herramienta: ll.herramienta, parametros: ll.parametros });
      const h = visibles().find((x) => x.nombre === ll.herramienta) as unknown as Herramienta<Record<string, unknown>> | undefined;
      let ok = false;
      let salida: string;
      if (!h) {
        salida = `herramienta desconocida: ${ll.herramienta}`;
      } else {
        let args = (ll.parametros ?? {}) as Record<string, unknown>;
        let forzar: string | undefined;
        let bloqueo: string | undefined;
        if (deps.ganchos) {
          const g = await deps.ganchos.ejecutar("antes-herramienta", { herramienta: h.nombre, parametros: args, ...(h.orden?.(args) !== undefined ? { orden: h.orden(args)! } : {}), turno });
          if (g.accion === "denegar") bloqueo = g.motivo ?? "denegado por un gancho";
          else { if (g.entrada) args = g.entrada; if (g.preguntar) forzar = g.motivo ?? "un gancho pide confirmación"; }
        }
        if (bloqueo !== undefined) {
          denegaciones++;
          salida = `denegado: ${bloqueo}`;
        } else {
          const rutas = h.rutas?.(args, deps.carpeta) ?? [];
          const permiso = evaluarPermiso(deps, h, args, ll.id, { carpeta: deps.carpeta, turno }, ev, senal, rutas, forzar);
          let x = await permiso.next();
          while (!x.done) { yield x.value; x = await permiso.next(); }
          const decision: Decision = x.value.decision;
          if (decision.accion !== "permitir") {
            denegaciones++;
            salida = `denegado: ${decision.motivo}`;
          } else {
            usadas.push(h.nombre);
            const uso = gasto.get(h.nombre);
            if (uso) uso.usos++;
            try {
              const r = await h.ejecutar(args, { carpeta: deps.carpeta, senal, perfil: decision.perfil, ...(decision.red ? { red: true } : {}) });
              ok = r.ok;
              salida = r.salida;
            } catch (e) {
              salida = `fallo al ejecutar: ${(e as Error).message}`;
            }
            if (deps.ganchos) {
              const g = await deps.ganchos.ejecutar("despues-herramienta", { herramienta: h.nombre, parametros: args, salida, ok, turno });
              if (g.accion === "denegar") { ok = false; salida = `bloqueado por un gancho tras ejecutar: ${g.motivo ?? "sin motivo"}`; }
            }
          }
        }
      }
      deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "herramienta", idLlamada: ll.id, herramienta: ll.herramienta, texto: salida, error: !ok } });
      pasos++;
      yield ev({ tipo: "herramienta.resultado", idLlamada: ll.id, ok, salida });
    }
    yield* entregar(deps.rumbo?.tomar() ?? []); // el límite entre herramientas: nunca a mitad de una
  }

  if (deps.ganchos) await deps.ganchos.ejecutar("turno-fin", { tarea, turno, motivo: resultado });
  yield ev({ tipo: "coste.turno", coste, uso, llamadasAlModelo });
  const punto = deps.sesion.marcarPunto(`fin-turno-${turno}`);
  yield ev({ tipo: "sesion.punto", punto, etiqueta: `fin-turno-${turno}` });
  const recibo: Recibo = { tarea, resultado, textoFinal, herramientasUsadas: usadas, denegaciones, llamadasAlModelo, coste, uso, ...(error ? { error } : {}),
    ...(correcciones.length > 0 ? { rumbo: correcciones } : {}), ...(deps.herramientasVisibles ? { herramientasGasto: [...gasto].map(([herramienta, x]) => ({ herramienta, fichas: x.fichas, enviadaEnLlamadas: x.enviada, usos: x.usos })), fichasAhorradas } : {}), ...(reintentos > 0 ? { reintentos: { cantidad: reintentos, coste: { moneda: "USD" as const, total: costeReintentos } } } : {}) };
  yield ev({ tipo: "recibo", recibo });
  return recibo;
}

/** Reconstruye los mensajes del modelo desde la rama; una compactación sustituye lo anterior por su resumen. */
export function mensajesParaModelo(sesion: Sesion, hasta?: string): MensajeModelo[] {
  let rama = sesion.rama();
  if (hasta !== undefined) rama = rama.slice(0, rama.findIndex((x) => x.id === hasta) + 1);
  let desde = 0;
  let resumen: string | undefined;
  rama.forEach((e, i) => {
    if (e.tipo === "compactacion") { resumen = e.resumen; desde = rama.findIndex((x) => x.id === e.hasta) + 1; }
    void i;
  });
  const out: MensajeModelo[] = resumen ? [{ rol: "usuario", texto: `Resumen de lo anterior: ${resumen}` }] : [];
  for (const e of rama.slice(desde)) if (e.tipo === "mensaje") out.push(e.mensaje);
  return out;
}

// Bucle de Esme sobre pi-agent-core. Misma firma y mismos eventos que el bucle propio de `nucleo/`:
// quien lo use solo ve contratos de Esme. La política se engancha en `beforeToolCall`.
// Correspondencia de nombres: un «turno» de Esme = agent_start..agent_end de pi (en pi, «turn» es una sola respuesta del modelo).
import "./sin-telemetria.js";
import { runAgentLoop, type AgentEvent, type AgentMessage, type AgentTool, type AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Api, Message, Model, Models, StreamOptions, ThinkingLevel, TranscriptContext } from "@earendil-works/pi-ai";
import type {
  ColaRumbo, CorreccionDeRecibo,
  Coste, Evento, Herramienta, Recibo, ResultadoTurno, Sesion, Uso, Decision,
} from "../../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../../contratos/index.js";
import { fabricaEventos, siguienteTurno } from "../../nucleo/eventos.js";
import { evaluarPermiso, type DependenciasPermisos } from "../../nucleo/permisos.js";
import { IDENTIDAD_ESME } from "./sin-telemetria.js";
import { aMensajeEsme, aMensajesPi, textoDe, usoDePi } from "./mensajes.js";
import { transmitirConReintentos } from "./reintentos-pi.js";
import type { OpcionesReintento } from "../../nucleo/reintentos.js";

export type DependenciasBuclePi = DependenciasPermisos & {
  readonly models: Models;
  readonly modelo: Model<Api>;
  readonly herramientas: readonly Herramienta<never>[];
  readonly sesion: Sesion;
  readonly carpeta: string;
  readonly sistema?: string;
  readonly razonamiento?: ThinkingLevel;
  /** Lo que la persona dice con la tarea en marcha: pi lo recoge entre herramientas (`getSteeringMessages`). */
  readonly rumbo?: ColaRumbo;
  /** Cuántas veces y con qué espera se repite una llamada que falla por algo pasajero (límite de ritmo, red). */
  readonly reintentos?: OpcionesReintento;
};

class Cola<T> {
  private items: T[] = [];
  private despertar: (() => void) | undefined;
  private cerrada = false;
  push(x: T) { this.items.push(x); this.despertar?.(); }
  cerrar() { this.cerrada = true; this.despertar?.(); }
  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    for (;;) {
      if (this.items.length > 0) { yield this.items.shift() as T; continue; }
      if (this.cerrada) return;
      await new Promise<void>((r) => { this.despertar = r; });
      this.despertar = undefined;
    }
  }
}

function aToolPi(h: Herramienta<Record<string, unknown>>, carpeta: string, decisiones: Map<string, Decision>): AgentTool<any> {
  return {
    name: h.nombre,
    label: h.nombre,
    description: h.descripcion,
    parameters: h.parametros as object,
    async execute(id, params, signal): Promise<AgentToolResult<undefined>> {
      const d = decisiones.get(id);
      const r = await h.ejecutar(params as Record<string, unknown>, { carpeta, senal: signal ?? new AbortController().signal, ...(d ? { perfil: d.perfil, ...(d.red ? { red: true } : {}) } : {}) });
      return { content: [{ type: "text", text: r.salida }], details: undefined, isError: !r.ok };
    },
  };
}

export async function* ejecutarTurnoPi(
  deps: DependenciasBuclePi,
  tarea: string,
  senal: AbortSignal = new AbortController().signal,
): AsyncGenerator<Evento, Recibo> {
  const turno = siguienteTurno();
  const ev = fabricaEventos(deps.sesion, turno);
  const cola = new Cola<Evento>();
  const herr = new Map(deps.herramientas.map((h) => [h.nombre, h as unknown as Herramienta<Record<string, unknown>>]));

  let coste: Coste = COSTE_CERO;
  let uso: Uso = USO_CERO;
  let llamadasAlModelo = 0;
  let denegaciones = 0;
  const usadas: string[] = [];
  let textoFinal = "";
  let resultado: ResultadoTurno = "completado";
  let error: string | undefined;
  const llamadasEmitidas = new Set<string>();
  const decisiones = new Map<string, Decision>();
  const correcciones: CorreccionDeRecibo[] = [];

  const emitirLlamada = (id: string, herramienta: string, parametros: unknown) => {
    if (llamadasEmitidas.has(id)) return;
    llamadasEmitidas.add(id);
    cola.push(ev({ tipo: "herramienta.llamada", idLlamada: id, herramienta, parametros }));
  };

  const previos = deps.sesion.rama().flatMap((e) => (e.tipo === "mensaje" ? [e.mensaje] : []));
  const mensajesPrevios: AgentMessage[] = aMensajesPi(previos, deps.modelo);
  if (deps.sistema) mensajesPrevios.unshift({ role: "system", content: deps.sistema, timestamp: Date.now() });
  const prompt: Message = { role: "user", content: tarea, timestamp: Date.now() };

  cola.push(ev({ tipo: "turno.inicio", tarea, modelo: deps.modelo.id }));
  deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: tarea } });

  const alEvento = (e: AgentEvent) => {
    if (e.type === "tool_execution_start") emitirLlamada(e.toolCallId, e.toolName, e.args);
    else if (e.type === "tool_execution_end") {
      const salida = textoDe((e.result?.content ?? []) as { type: string; text?: string }[]);
      cola.push(ev({ tipo: "herramienta.resultado", idLlamada: e.toolCallId, ok: !e.isError, salida }));
    } else if (e.type === "message_end") {
      const m = e.message as { role: string; usage?: Parameters<typeof usoDePi>[0]; stopReason?: string; errorMessage?: string };
      const esme = aMensajeEsme(m);
      if (esme) deps.sesion.anadir({ tipo: "mensaje", mensaje: esme });
      if (m.role === "assistant" && m.usage) {
        llamadasAlModelo++;
        const u = usoDePi(m.usage);
        coste = { moneda: "USD", total: coste.total + m.usage.cost.total };
        uso = { entrada: uso.entrada + u.entrada, salida: uso.salida + u.salida, cacheLeida: uso.cacheLeida + u.cacheLeida, cacheEscrita: uso.cacheEscrita + u.cacheEscrita };
        deps.sesion.anadir({ tipo: "uso", uso: u, coste: { moneda: "USD", total: m.usage.cost.total } });
        if (esme?.rol === "asistente" && esme.texto) { textoFinal = esme.texto; cola.push(ev({ tipo: "modelo.texto", texto: esme.texto })); }
        if (m.stopReason === "error") { resultado = "error"; error = m.errorMessage ?? "error del proveedor"; }
        if (m.stopReason === "aborted") resultado = "cancelado";
      }
    }
  };

  const bucle = runAgentLoop(
    [prompt],
    { messages: mensajesPrevios, tools: deps.herramientas.map((h) => aToolPi(h as unknown as Herramienta<Record<string, unknown>>, deps.carpeta, decisiones)) },
    {
      model: deps.modelo,
      reasoning: deps.razonamiento,
      identity: IDENTIDAD_ESME,
      getSteeringMessages: async () => (deps.rumbo?.tomar() ?? []).map((x) => {
        const paso = usadas.length + denegaciones;
        deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: x.texto } }); // pi no devuelve este mensaje por `message_end`
        correcciones.push({ id: x.id, paso, texto: x.texto });
        cola.push(ev({ tipo: "rumbo.entregado", id: x.id, texto: x.texto, paso }));
        return { role: "user", content: x.texto, timestamp: Date.now() } as Message;
      }),
      convertToLlm: (ms) => ms.filter((m): m is Message => ["system", "user", "assistant", "toolResult"].includes((m as { role: string }).role)),
      async beforeToolCall({ toolCall, args }) {
        emitirLlamada(toolCall.id, toolCall.name, args);
        const h = herr.get(toolCall.name);
        if (!h) return { block: true, reason: `herramienta desconocida: ${toolCall.name}` };
        const a = (args ?? {}) as Record<string, unknown>;
        let forzar: string | undefined;
        if (deps.ganchos) {
          const orden = h.orden?.(a);
          const g = await deps.ganchos.ejecutar("antes-herramienta", { herramienta: h.nombre, parametros: a, ...(orden !== undefined ? { orden } : {}), turno });
          // pi no deja cambiar los argumentos en `beforeToolCall`: un gancho que reescribe BLOQUEA (falla cerrado) en este bucle.
          if (g.accion === "denegar" || g.entrada) { denegaciones++; return { block: true, reason: `denegado: ${g.entrada ? "un gancho quiso reescribir la entrada y el bucle de pi aún no lo admite (falla cerrado)" : (g.motivo ?? "denegado por un gancho")}` }; }
          if (g.preguntar) forzar = g.motivo ?? "un gancho pide confirmación";
        }
        const permiso = evaluarPermiso(deps, h, a, toolCall.id, { carpeta: deps.carpeta, turno }, ev, senal, h.rutas?.(a, deps.carpeta) ?? [], forzar);
        let x = await permiso.next();
        while (!x.done) { cola.push(x.value); x = await permiso.next(); }
        const decision: Decision = x.value.decision;
        decisiones.set(toolCall.id, decision);
        if (decision.accion !== "permitir") { denegaciones++; return { block: true, reason: `denegado: ${decision.motivo}` }; }
        usadas.push(h.nombre);
        return undefined;
      },
    },
    async (e) => alEvento(e),
    senal,
    (modelo, contexto: TranscriptContext, opciones) => transmitirConReintentos(() => deps.models.streamSimple(modelo as Model<Api>, contexto, opciones as StreamOptions), {
      ...deps.reintentos, senal,
      alReintentar: (r) => cola.push(ev({ tipo: "modelo.reintento", intento: r.intento, maximo: r.maximo, esperaMs: r.esperaMs, clase: r.clase, error: r.error, coste: COSTE_CERO })),
      alCorte: (e) => cola.push(ev({ tipo: "modelo.corte", clase: "cuota", error: e, relevo: true })),
    }),
  );

  const fin = bucle.then(
    () => undefined,
    (e: unknown) => { resultado = "error"; error = (e as Error).message; },
  ).finally(() => cola.cerrar());

  for await (const e of cola) yield e;
  await fin;
  if (senal.aborted && resultado === "completado") resultado = "cancelado";

  yield ev({ tipo: "coste.turno", coste, uso, llamadasAlModelo });
  const punto = deps.sesion.marcarPunto(`fin-turno-${turno}`);
  yield ev({ tipo: "sesion.punto", punto, etiqueta: `fin-turno-${turno}` });
  const recibo: Recibo = { tarea, resultado, textoFinal, herramientasUsadas: usadas, denegaciones, llamadasAlModelo, coste, uso, ...(error ? { error } : {}), ...(correcciones.length > 0 ? { rumbo: correcciones } : {}) };
  yield ev({ tipo: "recibo", recibo });
  return recibo;
}

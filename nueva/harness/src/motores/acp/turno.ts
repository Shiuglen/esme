// Un turno de Esme hecho por un programa oficial que habla ACP (Agent Client Protocol): OpenCode (`opencode acp`), Gemini CLI
// (`gemini --acp`), Qwen Code… El programa usa la sesión que la persona YA inició con él; Esme no ve ni toca sus credenciales.
// Misma firma y mismos eventos que los demás bucles: el servidor no nota la diferencia.
// Garantiza:
//  - Por defecto el programa corre DENTRO de la caja de Esme (`lanzadorAislado`): solo puede escribir en la copia y en sus propias
//    carpetas de estado; el resto del HOME no existe para él. Si no hay caja, no se lanza.
//  - Lo que el programa pregunta (`session/request_permission`) lo decide la política de Esme y, si toca, la persona.
//  - Hablarle mientras trabaja: se corta lo que hace (`session/cancel`) y sigue, en la misma conversación, con lo que le dijiste.
//  - La conversación se retoma en el turno siguiente (`session/load`) si el programa lo admite.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ColaRumbo, CorreccionDeRecibo, Coste, Efecto, Evento, Recibo, ResultadoTurno, Sesion, Uso } from "../../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../../contratos/index.js";
import { fabricaEventos, siguienteTurno } from "../../nucleo/eventos.js";
import { evaluarPermiso, type DependenciasPermisos } from "../../nucleo/permisos.js";
import { motivoDeError } from "../../nucleo/reintentos.js";
import type { Lanzador } from "../aislar-motor.js";
import { herramientaDescrita } from "../claude-code/permisos.js";
import { ConexionRpc } from "./rpc.js";
import type {
  ActualizacionSesionHija,
  CapacidadesSesionAcp,
  LlamadaHerramientaAcp,
  NotificacionSesion,
  PeticionPermisoAcp,
  RespuestaForkSesion,
  RespuestaInitialize,
  RespuestaPermisoAcp,
  RespuestaPrompt,
  RespuestaResumeSesion,
  RespuestaSesion,
  TipoHerramientaAcp,
} from "./tipos.js";
import { VERSION_PROTOCOLO_ACP, capacidadesSesionAcp } from "./tipos.js";

export type DependenciasAcp = DependenciasPermisos & {
  /** Ejecutable (ruta absoluta) y argumentos que lo ponen a hablar ACP por stdio. */
  readonly argv: readonly string[];
  /** Cómo se llama el programa para la persona («OpenCode», «Gemini», «Qwen Code»). */
  readonly nombre: string;
  /** Valor de su opción de modelo (`session/set_config_option`, categoría `model`). Sin él, el que tenga puesto la persona. */
  readonly modelo?: string;
  readonly sesion: Sesion;
  readonly carpeta: string;
  readonly sistema?: string;
  readonly lanzador: Lanzador;
  /** Entorno YA filtrado (`entornoDeMotor`). */
  readonly entorno: Readonly<Record<string, string>>;
  /** Carpetas de estado del programa (su sesión): con escritura dentro de la caja. */
  readonly estado?: readonly string[];
  /** Su instalación: solo lectura dentro de la caja. */
  readonly lectura?: readonly string[];
  readonly rumbo?: ColaRumbo;
  /** Dónde guarda Esme el id de conversación del programa (por defecto, junto a la copia). */
  readonly ficheroDeSesion?: string;
  /** Si se indica y el agente declara `sessionCapabilities.fork`, bifurca esta sesión existente (`session/fork`) sin releer el repo. */
  readonly sesionOrigenFork?: string;
  /** Si `true`, falla explícitamente cuando se pidió `sesionOrigenFork` pero el agente no soporta `session/fork`. */
  readonly exigirFork?: boolean;
  /** Si `true` y el agente declara `sessionCapabilities.close`, cierra la sesión ACP limpiamente al finalizar el turno. */
  readonly cerrarSesionAlTerminar?: boolean;
  /** Receptor para actualizaciones de sesiones hijas (`_meta["opencode/child-session-updates"]`). */
  readonly alActualizacionHija?: (evento: ActualizacionSesionHija) => void;
  /** Notifica las capacidades ACP v1 negociadas y el `sessionId` efectivo elegido para el turno. */
  readonly alCapacidades?: (caps: CapacidadesSesionAcp, sessionId: string) => void;
  /** Normaliza códigos de salida específicos del motor (p. ej. código `55` de Qwen Code por límite de presupuesto). */
  readonly interpretarCodigoSalida?: (codigo: number | null, senal: string | null, stderr: string) => string | undefined;
  /** Gancho de limpieza garantizado en `finally` (p. ej. borrar archivo temporal `--policy` de Gemini). */
  readonly alFinalizar?: () => Promise<void> | void;
};

class Cola<T> {
  private items: T[] = [];
  private despertar: (() => void) | undefined;
  private cerrada = false;
  push(x: T) { if (!this.cerrada) { this.items.push(x); this.despertar?.(); } }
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

const NOMBRE: Readonly<Record<TipoHerramientaAcp, string | undefined>> = { read: "leer", edit: "editar", delete: "editar", move: "editar", execute: "ejecutar", search: "buscar", fetch: "WebFetch", think: undefined, switch_mode: undefined, other: undefined };
const EFECTO: Readonly<Record<TipoHerramientaAcp, Efecto>> = { read: "leer", search: "leer", think: "leer", switch_mode: "leer", edit: "escribir", delete: "escribir", move: "escribir", execute: "ejecutar", fetch: "red", other: "ejecutar" };
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const cad = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

/** Lo que Esme entiende de una llamada ACP: nombre de siempre, ruta (absoluta y relativa a la copia) y orden. */
export function leerLlamadaAcp(l: LlamadaHerramientaAcp, carpeta: string): { herramienta: string; parametros: Record<string, unknown>; tipo: TipoHerramientaAcp; rutas: string[]; orden?: string } {
  const tipo: TipoHerramientaAcp = l.kind ?? "other";
  const cruda = obj(l.rawInput);
  const ruta = cad(l.locations?.[0]?.path) ?? cad(cruda.filePath) ?? cad(cruda.file_path) ?? cad(cruda.path);
  const abs = ruta ? (path.isAbsolute(ruta) ? ruta : path.join(carpeta, ruta)) : undefined;
  const rel = abs && (abs === carpeta || abs.startsWith(carpeta + path.sep)) ? path.relative(carpeta, abs) || "." : ruta;
  const orden = cad(cruda.command) ?? (tipo === "execute" ? cad(l.title) : undefined);
  const herramienta = NOMBRE[tipo] ?? cad(l.name) ?? cad(l.title) ?? "herramienta";
  const parametros = orden !== undefined && tipo === "execute" ? { command: orden } : rel !== undefined ? { path: rel } : Object.keys(cruda).length > 0 ? cruda : { titulo: l.title ?? "" };
  return { herramienta, parametros, tipo, rutas: abs ? [abs] : tipo === "search" ? [carpeta] : [], ...(orden !== undefined ? { orden } : {}) };
}

const textoDeLlamada = (l: LlamadaHerramientaAcp): string => {
  const partes = (l.content ?? []).map((c) => (c.type === "content" && c.content.type === "text" ? c.content.text : c.type === "diff" ? `cambió ${c.path}` : "")).filter(Boolean);
  if (partes.length > 0) return partes.join("\n");
  const s = obj(l.rawOutput);
  return cad(s.output) ?? cad(s.error) ?? (typeof l.rawOutput === "string" ? l.rawOutput : "");
};

export async function* ejecutarTurnoAcp(deps: DependenciasAcp, tarea: string, senal: AbortSignal = new AbortController().signal): AsyncGenerator<Evento, Recibo> {
  const turno = siguienteTurno();
  const ev = fabricaEventos(deps.sesion, turno);
  const cola = new Cola<Evento>();
  const fichero = deps.ficheroDeSesion ?? path.join(path.dirname(deps.carpeta), "motor-acp.json");

  let coste: Coste = COSTE_CERO;
  let uso: Uso = USO_CERO;
  let llamadasAlModelo = 0;
  let denegaciones = 0;
  const usadas: string[] = [];
  let textoFinal = "";
  let resultado: ResultadoTurno = "completado";
  let error: string | undefined;
  const correcciones: CorreccionDeRecibo[] = [];

  cola.push(ev({ tipo: "turno.inicio", tarea, modelo: deps.modelo ?? deps.nombre }));
  deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: tarea } });

  let proc: Awaited<ReturnType<Lanzador["lanzar"]>> | undefined;
  let salidaProceso: { readonly codigo: number | null; readonly senal: string | null } | undefined;
  const trabajo = (async () => {
    proc = await deps.lanzador.lanzar({ argv: deps.argv, copia: deps.carpeta, entorno: deps.entorno, ...(deps.estado ? { estado: deps.estado } : {}), ...(deps.lectura ? { lectura: deps.lectura } : {}) });
    const con = new ConexionRpc(proc.stdout, proc.stdin);
    void proc.fin.then((fin) => {
      salidaProceso = fin;
      const detalle = deps.interpretarCodigoSalida?.(fin.codigo, fin.senal, proc?.stderr() ?? "");
      con.cerrar(new Error(detalle ?? `${deps.nombre} se cerró`));
    });
    const alAbortar = () => { try { if (sid) con.notificar("session/cancel", { sessionId: sid }); } catch { /* cerrado */ } void proc?.terminar(800); };
    senal.addEventListener("abort", alAbortar, { once: true });

    let sid: string | undefined;
    let capsNegociadas: CapacidadesSesionAcp = capacidadesSesionAcp();
    let enSilencio = false; // al retomar, el programa repite la conversación vieja: no es de este turno
    let hablando = "";
    const vistas = new Map<string, LlamadaHerramientaAcp>();
    const emitidas = new Set<string>();
    const resueltas = new Set<string>();
    const soltarTexto = () => {
      const t = hablando.trim(); hablando = "";
      if (!t) return;
      textoFinal = t; llamadasAlModelo++;
      deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "asistente", texto: t, llamadas: [] } });
      cola.push(ev({ tipo: "modelo.texto", texto: t }));
    };
    const emitirLlamada = (l: LlamadaHerramientaAcp) => {
      if (emitidas.has(l.toolCallId)) return;
      emitidas.add(l.toolCallId);
      soltarTexto();
      const x = leerLlamadaAcp(l, deps.carpeta);
      cola.push(ev({ tipo: "herramienta.llamada", idLlamada: l.toolCallId, herramienta: x.herramienta, parametros: x.parametros }));
    };
    const fundir = (n: LlamadaHerramientaAcp): LlamadaHerramientaAcp => {
      const a = vistas.get(n.toolCallId);
      const limpio = Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined && v !== null)) as LlamadaHerramientaAcp;
      const f = { ...a, ...limpio };
      vistas.set(n.toolCallId, f);
      return f;
    };

    con.alNotificar("session/update", (p) => {
      if (enSilencio) return;
      const notif = p as unknown as NotificacionSesion;
      const u = notif.update;
      if (!u) return;

      // Soporte ACP v1 `_meta["opencode/child-session-updates"]` (notificaciones de subagentes/sesiones hijas)
      const metaNotif = obj(notif._meta);
      const metaUpdate = obj((u as { _meta?: unknown })._meta);
      const hijoInfoRaw = metaNotif["opencode/child-session-updates"] ?? metaUpdate["opencode/child-session-updates"];
      const esActualizacionHija =
        (hijoInfoRaw !== undefined && hijoInfoRaw !== null && hijoInfoRaw !== false) ||
        (capsNegociadas.childSessionUpdates && sid !== undefined && typeof notif.sessionId === "string" && notif.sessionId !== sid);
      if (esActualizacionHija) {
        const hijoObj = obj(hijoInfoRaw);
        const childSessionId =
          cad(hijoObj.childSessionId) ??
          cad(hijoObj.sessionId) ??
          (typeof notif.sessionId === "string" && notif.sessionId !== sid ? notif.sessionId : "hija");
        const parentSessionId = cad(hijoObj.parentSessionId) ?? sid ?? notif.sessionId ?? "";
        deps.alActualizacionHija?.({
          parentSessionId,
          childSessionId,
          update: u,
          ...(Object.keys(metaNotif).length > 0 ? { meta: metaNotif } : Object.keys(metaUpdate).length > 0 ? { meta: metaUpdate } : {}),
        });
        return;
      }

      if (u.sessionUpdate === "agent_message_chunk") { if (u.content.type === "text") hablando += u.content.text; }
      else if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
        const l = fundir(u);
        if (l.kind === "think") return;
        // Se enseña cuando ya se sabe qué es (al empezar a ejecutarse o al acabar), no con el aviso vacío del principio.
        if (l.status === "in_progress" || l.status === "completed" || l.status === "failed") emitirLlamada(l);
        if ((l.status === "completed" || l.status === "failed") && !resueltas.has(l.toolCallId)) {
          resueltas.add(l.toolCallId);
          if (l.status === "completed") usadas.push(leerLlamadaAcp(l, deps.carpeta).herramienta);
          cola.push(ev({ tipo: "herramienta.resultado", idLlamada: l.toolCallId, ok: l.status === "completed", salida: textoDeLlamada(l).slice(0, 20_000) }));
        }
      } else if (u.sessionUpdate === "usage_update" && u.cost && Number.isFinite(u.cost.amount)) coste = { moneda: "USD", total: u.cost.amount };
    });

    con.alPedir("session/request_permission", async (p) => {
      const pet = p as unknown as PeticionPermisoAcp;
      const l = fundir(pet.toolCall);
      emitirLlamada(l);
      const x = leerLlamadaAcp(l, deps.carpeta);
      const h = herramientaDescrita({ herramienta: x.herramienta, efectos: [EFECTO[x.tipo]], rutas: x.rutas, ...(x.orden !== undefined ? { orden: x.orden } : {}) });
      const permiso = evaluarPermiso(deps, h, obj(l.rawInput), l.toolCallId, { carpeta: deps.carpeta, turno }, ev, senal, x.rutas);
      let r = await permiso.next();
      while (!r.done) { cola.push(r.value); r = await permiso.next(); }
      const si = r.value.decision.accion === "permitir";
      if (!si) denegaciones++;
      const opcion = pet.options.find((o) => o.kind === (si ? "allow_once" : "reject_once")) ?? pet.options.find((o) => o.kind.startsWith(si ? "allow" : "reject"));
      const resp: RespuestaPermisoAcp = opcion ? { outcome: { outcome: "selected", optionId: opcion.optionId } } : { outcome: { outcome: "cancelled" } };
      return resp;
    });

    try {
      const ini = await con.pedir<RespuestaInitialize>("initialize", { protocolVersion: VERSION_PROTOCOLO_ACP, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "esme", title: "Esme", version: "0.1" } }, { senal, plazoMs: 45_000 });
      capsNegociadas = capacidadesSesionAcp(ini.agentCapabilities);
      let nueva = true;
      const guardarSesion = (idSesion: string) => {
        try { mkdirSync(path.dirname(fichero), { recursive: true }); writeFileSync(fichero, JSON.stringify({ programa: deps.nombre, sesion: idSesion })); } catch { /* sin retomar la próxima vez */ }
      };

      // 1. Bifurcación directa (`session/fork`) cuando se solicita partir de una sesión ya explorada
      if (deps.sesionOrigenFork) {
        if (capsNegociadas.fork) {
          const forked = await con.pedir<RespuestaForkSesion>(
            "session/fork",
            { sessionId: deps.sesionOrigenFork, cwd: deps.carpeta, mcpServers: [] },
            { senal, plazoMs: 60_000 },
          );
          if (!forked.sessionId) throw new Error(`${deps.nombre} devolvió session/fork sin sessionId`);
          sid = forked.sessionId;
          nueva = false;
          guardarSesion(sid);
        } else if (deps.exigirFork) {
          throw new Error(`${deps.nombre} no declara capacidad ACP session/fork`);
        }
      }

      // 2. Retomar sesión guardada (`session/resume` preferido si el agente lo declara; si no `session/load`)
      const guardado = !sid
        ? (() => { try { const j = JSON.parse(readFileSync(fichero, "utf8")) as { programa?: string; sesion?: string }; return j.programa === deps.nombre ? j.sesion : undefined; } catch { return undefined; } })()
        : undefined;
      if (!sid && guardado && capsNegociadas.resume) {
        enSilencio = true;
        try {
          const resumed = await con.pedir<RespuestaResumeSesion>("session/resume", { sessionId: guardado, cwd: deps.carpeta, mcpServers: [] }, { senal, plazoMs: 60_000 });
          sid = resumed?.sessionId ?? guardado;
          nueva = false;
          guardarSesion(sid);
        } catch { /* intenta session/load o nueva */ }
        enSilencio = false; hablando = ""; vistas.clear();
      }
      if (!sid && guardado && capsNegociadas.loadSession) {
        enSilencio = true;
        try { await con.pedir("session/load", { sessionId: guardado, cwd: deps.carpeta, mcpServers: [] }, { senal, plazoMs: 60_000 }); sid = guardado; nueva = false; } catch { /* no se pudo retomar: conversación nueva */ }
        enSilencio = false; hablando = ""; vistas.clear();
      }
      if (!sid) {
        const s = await con.pedir<RespuestaSesion>("session/new", { cwd: deps.carpeta, mcpServers: [] }, { senal, plazoMs: 60_000 });
        sid = s.sessionId;
        if (sid) guardarSesion(sid);
      }
      if (sid) deps.alCapacidades?.(capsNegociadas, sid);
      if (deps.modelo) {
        try { await con.pedir("session/set_config_option", { sessionId: sid, configId: "model", value: deps.modelo }, { senal, plazoMs: 30_000 }); }
        catch (e) { throw new Error(`${deps.nombre} no tiene disponible el modelo «${deps.modelo}»: ${(e as Error).message}`); }
      }
      let texto = nueva && deps.sistema ? `${deps.sistema}\n\n---\n\n${tarea}` : tarea;
      for (;;) {
        const dichos: { id: string; texto: string }[] = [];
        const vigia = setInterval(() => {
          const r = deps.rumbo?.tomar() ?? [];
          if (r.length === 0) return;
          dichos.push(...r);
          try { con.notificar("session/cancel", { sessionId: sid }); } catch { /* cerrado */ }
        }, 300);
        let r: RespuestaPrompt;
        try { r = await con.pedir<RespuestaPrompt>("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: texto }] }, { senal }); }
        finally { clearInterval(vigia); }
        soltarTexto();
        if (r.usage) uso = { entrada: uso.entrada + r.usage.inputTokens, salida: uso.salida + r.usage.outputTokens, cacheLeida: uso.cacheLeida + (r.usage.cachedReadTokens ?? 0), cacheEscrita: uso.cacheEscrita + (r.usage.cachedWriteTokens ?? 0) };
        dichos.push(...(deps.rumbo?.tomar() ?? []));
        if (dichos.length > 0 && !senal.aborted) {
          // La persona habló: lo que estaba haciendo se cortó y sigue con su indicación, en la misma conversación.
          for (const d of dichos) {
            const paso = usadas.length + denegaciones;
            deps.sesion.anadir({ tipo: "mensaje", mensaje: { rol: "usuario", texto: d.texto } });
            correcciones.push({ id: d.id, paso, texto: d.texto });
            cola.push(ev({ tipo: "rumbo.entregado", id: d.id, texto: d.texto, paso }));
          }
          texto = dichos.map((d) => d.texto).join("\n\n");
          continue;
        }
        if (r.stopReason === "cancelled") resultado = "cancelado";
        else if (r.stopReason === "refusal") { resultado = "error"; error = `${deps.nombre} se negó a hacerlo. Puedes pedírselo a otra IA.`; }
        else if (r.stopReason === "max_tokens" || r.stopReason === "max_turn_requests") { resultado = "error"; error = `${deps.nombre} se quedó a medias: llegó a su tope de respuesta.`; }
        break;
      }
      if (deps.cerrarSesionAlTerminar && sid && capsNegociadas.close && !senal.aborted) {
        await con.pedir("session/close", { sessionId: sid }, { plazoMs: 5_000 }).catch(() => undefined);
      }
    } finally {
      senal.removeEventListener("abort", alAbortar);
      con.cerrar();
    }
  })().catch(async (e: unknown) => {
    if (senal.aborted) { resultado = "cancelado"; return; }
    resultado = "error";
    if (!salidaProceso && proc) {
      salidaProceso = await Promise.race([
        proc.fin,
        new Promise<undefined>((r) => { setTimeout(() => r(undefined), 500).unref(); }),
      ]);
    }
    const cola2 = proc?.stderr().trim().split("\n").slice(-2).join(" ").slice(0, 240) ?? "";
    const normalizado = salidaProceso
      ? deps.interpretarCodigoSalida?.(salidaProceso.codigo, salidaProceso.senal, proc?.stderr() ?? "")
      : undefined;
    if (normalizado) {
      error = normalizado;
      return;
    }
    const m = (e as Error).message;
    error = /auth|login|unauthor|credential|api key/i.test(`${m} ${cola2}`) ? `${deps.nombre} no tiene sesión iniciada o su cuenta no puede usar este modelo. Ábrelo en una terminal, entra con tu cuenta y vuelve a intentarlo.` : motivoDeError(`${m}${cola2 && !m.includes(cola2) ? ` (${cola2})` : ""}`);
  }).finally(() => cola.cerrar());

  let finalizadorEjecutado = false;
  const finalizar = async () => {
    if (finalizadorEjecutado) return;
    finalizadorEjecutado = true;
    await deps.alFinalizar?.();
  };

  try {
    for await (const e of cola) yield e;
    await trabajo;
    await proc?.terminar(600);
  } finally {
    await finalizar();
  }
  if (salidaProceso && resultado === "completado") {
    const norm = deps.interpretarCodigoSalida?.(salidaProceso.codigo, salidaProceso.senal, proc?.stderr() ?? "");
    if (norm) {
      resultado = "error";
      error = norm;
    }
  }
  if (senal.aborted && resultado === "completado") resultado = "cancelado";

  if (uso !== USO_CERO || coste !== COSTE_CERO) deps.sesion.anadir({ tipo: "uso", uso, coste });
  yield ev({ tipo: "coste.turno", coste, uso, llamadasAlModelo });
  const punto = deps.sesion.marcarPunto(`fin-turno-${turno}`);
  yield ev({ tipo: "sesion.punto", punto, etiqueta: `fin-turno-${turno}` });
  const recibo: Recibo = { tarea, resultado, textoFinal, herramientasUsadas: usadas, denegaciones, llamadasAlModelo, coste, uso, ...(error ? { error } : {}), ...(correcciones.length > 0 ? { rumbo: correcciones } : {}) };
  yield ev({ tipo: "recibo", recibo });
  return recibo;
}

/** ¿Existe ya una conversación guardada de este programa para esta copia? (para pruebas y diagnóstico) */
export const hayConversacionAcp = (carpeta: string): boolean => existsSync(path.join(path.dirname(carpeta), "motor-acp.json"));

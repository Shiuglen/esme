// Puente ACP (Agent Client Protocol): un editor o cliente que hable ACP usa el harness sin código propio. El protocolo propio sigue
// siendo el núcleo; esto solo traduce. Hacia ACP: eventos → `session/update`, `aprobacion-pedida` → `session/request_permission`.
// Lo que ACP no define va como EXTENSIÓN (campos `_meta` y métodos que empiezan por `_`, como manda ACP): el recibo de verificación
// y la copia aislada pendiente (`_esme/copia.aplicar`, `_esme/copia.descartar`). La carpeta real no se toca hasta que el cliente aplica.
// Forma de los mensajes: sacada de la documentación de ACP (initialize, prompt-turn); la de `session/request_permission` y
// `session/set_config_option` está escrita de la especificación y NO se contrastó con un editor real.
import type { Readable, Writable } from "node:stream";
import { DivisorLineas } from "../protocolo/mensajes.js";
import type { ServidorEsme } from "../servidor/servidor.js";

type Json = Record<string, any>;
type Sesion = { cwd: string; esme?: string; modelo?: string; razonamiento?: string; turno?: { fin: (r: Json | Error) => void; verifica: boolean; estado?: string; recibo?: Json; verif?: Json } };

const KIND: Record<string, string> = { leer: "read", escribir: "edit", editar: "edit", ejecutar: "execute" };
const OPCION: Record<string, { name: string; kind: string }> = {
  "permitir-una-vez": { name: "Permitir una vez", kind: "allow_once" },
  "permitir-prefijo": { name: "Permitir siempre este prefijo", kind: "allow_always" },
  denegar: { name: "Denegar", kind: "reject_once" },
};
const TERMINALES = new Set(["terminada", "cancelada", "error", "cortada"]);

export function puenteAcp(servidor: ServidorEsme, entrada: Readable, salida: Writable, o: { modelo?: string; verificar?: boolean } = {}): { cerrar(): void } {
  const sesiones = new Map<string, Sesion>();
  const porEsme = new Map<string, string>();
  const pendientes = new Map<number, (m: Json) => void>(); // peticiones nuestras al servidor
  const alCliente = new Map<number | string, (m: Json) => void>(); // peticiones nuestras al cliente ACP
  let n = 0, nc = 0, nId = 0;
  const enviar = (m: Json) => { salida.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"); };
  const sesion = (id: unknown): Sesion => { const s = sesiones.get(String(id)); if (!s) throw Object.assign(new Error(`sesión ACP desconocida: ${String(id)}`), { code: -32602 }); return s; };

  const c = servidor.abrirConexion({
    etiqueta: "acp", cerrar: () => undefined,
    enviar: (t) => { for (const m of [JSON.parse(t)].flat() as Json[]) deServidor(m); },
  });
  const llamar = async (method: string, params?: Json): Promise<Json> => {
    const id = ++n;
    const r = new Promise<Json>((res) => pendientes.set(id, res));
    await servidor.recibir(c, JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }));
    const m = await r;
    if (m.error) throw Object.assign(new Error(m.error.message), { code: m.error.code });
    return m.result;
  };
  const inicio = llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "esme-acp" }, capacidades: ["aprobaciones"] });

  function deServidor(m: Json): void {
    if (m.id !== undefined && pendientes.has(m.id)) { const f = pendientes.get(m.id)!; pendientes.delete(m.id); f(m); return; }
    if (m.method === "evento") void evento(m.params.sesion, m.params.evento).catch(() => undefined);
  }

  async function evento(esme: string, e: Json): Promise<void> {
    const sid = porEsme.get(esme);
    const s = sid ? sesiones.get(sid) : undefined;
    if (!sid || !s) return;
    const upd = (update: Json) => enviar({ method: "session/update", params: { sessionId: sid, update } });
    switch (e.tipo) {
      case "modelo.texto": upd({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: e.texto } }); break;
      case "modelo.reintento": upd({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `Reintento ${e.intento}/${e.maximo} (${e.clase}): ${e.error}` } }); break;
      case "rumbo.entregado": upd({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `Rumbo cambiado en el paso ${e.paso}: ${e.texto}` } }); break;
      case "herramienta.llamada":
        upd({ sessionUpdate: "tool_call", toolCallId: e.idLlamada, title: `${e.herramienta}`, kind: KIND[e.herramienta] ?? "other", status: "pending", rawInput: e.parametros }); break;
      case "herramienta.resultado":
        upd({ sessionUpdate: "tool_call_update", toolCallId: e.idLlamada, status: e.ok ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: e.salida } }] }); break;
      case "aprobacion-pedida": {
        const id = ++nc;
        const r = new Promise<Json>((res) => alCliente.set(id, res));
        enviar({ id, method: "session/request_permission", params: {
          sessionId: sid,
          toolCall: { toolCallId: e.idLlamada, title: e.orden ?? e.herramienta, kind: KIND[e.herramienta] ?? "other", status: "pending", rawInput: e.parametros },
          options: e.respuestasPosibles.map((x: string) => ({ optionId: x, ...OPCION[x] })),
        } });
        const resp = await r;
        const out = resp.result?.outcome;
        const respuesta = out?.outcome === "selected" && e.respuestasPosibles.includes(out.optionId) ? out.optionId : "denegar"; // cancelada o rara: denegar
        await llamar("aprobacion.responder", { sesion: esme, id: e.id, respuesta }).catch(() => undefined);
        break;
      }
      case "recibo": if (s.turno) s.turno.recibo = e.recibo; break;
      case "verificacion.recibo": if (s.turno) { s.turno.verif = e.recibo; if (s.turno.estado) await cerrarTurno(sid, s); } break;
      case "tarea.estado":
        if (s.turno && TERMINALES.has(e.estado)) { s.turno.estado = e.estado; if (!(e.estado === "terminada" && s.turno.verifica)) await cerrarTurno(sid, s); }
        break;
    }
  }

  async function cerrarTurno(sid: string, s: Sesion): Promise<void> {
    const t = s.turno; if (!t) return;
    s.turno = undefined;
    if (t.estado === "error" || t.estado === "cortada") { t.fin(Object.assign(new Error(`la tarea acabó en «${t.estado}»`), { code: -32603 })); return; }
    const dif = await llamar("copia.diferencia", { sesion: s.esme!, maxParche: 0 }).catch(() => undefined);
    const stopReason = t.estado === "cancelada" ? "cancelled" : t.recibo?.resultado === "denegado" ? "refusal" : "end_turn";
    t.fin({ stopReason, _meta: { "esme/recibo": t.recibo ?? null, "esme/verificacion": t.verif ?? null, "esme/copia": dif ? { sesion: s.esme, archivos: dif.archivos } : null } });
  }

  async function opciones(s: Sesion): Promise<Json[]> {
    const lista = (await llamar("modelo.listar", { limite: 50 }).catch(() => undefined)) as { modelos: Json[]; escalera: string[] } | undefined;
    if (!lista || lista.modelos.length === 0) return [];
    const actual = s.modelo ?? o.modelo ?? lista.modelos[0]!.id;
    const info = lista.modelos.find((m) => m.id === actual);
    const r: Json[] = [{ id: "model", name: "Modelo", category: "model", type: "select", currentValue: actual,
      options: [...(lista.escalera.length ? [{ value: "auto", name: "Auto (escalera: barato primero)" }] : []), ...lista.modelos.map((m) => ({ value: m.id, name: m.id, description: m.precio ? `${m.precio.entradaPorMillon}/${m.precio.salidaPorMillon} USD por millón · acierto medido: ${m.estadistica.acierto === null ? "sin datos" : Math.round(m.estadistica.acierto * 100) + " %"}` : undefined }))] }];
    if (info?.niveles?.length) r.push({ id: "thought_level", name: "Razonamiento", category: "thought_level", type: "select", currentValue: s.razonamiento ?? "off", options: info.niveles.map((v: string) => ({ value: v, name: v })) });
    return r;
  }

  const metodos: Record<string, (p: Json) => Promise<Json>> = {
    async initialize(p) {
      await inicio;
      return { protocolVersion: 1, agentCapabilities: { loadSession: false, promptCapabilities: { image: false, audio: false, embeddedContext: true }, mcpCapabilities: { http: false, sse: false } },
        agentInfo: { name: "esme-harness", title: "Esme", version: "0.1.0" }, authMethods: [] , _meta: { "esme/extensiones": ["_esme/copia.aplicar", "_esme/copia.descartar", "esme/recibo", "esme/verificacion", "esme/copia"], clienteProtocolo: p.protocolVersion } };
    },
    async "session/new"(p) {
      if (typeof p.cwd !== "string" || p.cwd === "") throw Object.assign(new Error("falta `cwd`"), { code: -32602 });
      const id = `acp-${++nId}-${Math.random().toString(36).slice(2, 8)}`;
      const s: Sesion = { cwd: p.cwd };
      sesiones.set(id, s);
      return { sessionId: id, configOptions: await opciones(s) };
    },
    async "session/set_config_option"(p) {
      const s = sesion(p.sessionId);
      if (p.configId === "model") s.modelo = String(p.value);
      else if (p.configId === "thought_level") s.razonamiento = String(p.value);
      else throw Object.assign(new Error(`opción desconocida: ${String(p.configId)}`), { code: -32602 });
      if (s.esme) await llamar("sesion.configurar", { sesion: s.esme, ...(p.configId === "model" ? { modelo: s.modelo } : { razonamiento: s.razonamiento }) });
      return { configOptions: await opciones(s) };
    },
    async "session/prompt"(p) {
      const s = sesion(p.sessionId);
      if (s.turno) throw Object.assign(new Error("ya hay un turno en marcha en esta sesión"), { code: -32602 });
      const texto = (p.prompt as Json[]).map((b) => (b.type === "text" ? b.text : b.type === "resource" && b.resource?.text ? `[${b.resource.uri}]\n${b.resource.text}` : "")).filter(Boolean).join("\n\n");
      if (!texto) throw Object.assign(new Error("el prompt no trae texto"), { code: -32602 });
      const verifica = o.verificar !== false;
      const fin = new Promise<Json>((res, rej) => { s.turno = { fin: (r) => (r instanceof Error ? rej(r) : res(r)), verifica }; });
      try {
        if (!s.esme) {
          const r = await llamar("sesion.crear", { carpeta: s.cwd, tarea: texto, verificar: verifica, ...((s.modelo ?? o.modelo) ? { modelo: s.modelo ?? o.modelo } : {}), ...(s.razonamiento ? { razonamiento: s.razonamiento } : {}) });
          s.esme = r.sesion; porEsme.set(r.sesion, String(p.sessionId));
        } else await llamar("sesion.seguir", { sesion: s.esme, texto, verificar: verifica });
      } catch (e) { s.turno = undefined; throw e; }
      return fin;
    },
    async "_esme/copia.aplicar"(p) { const s = sesion(p.sessionId); return llamar("copia.aplicar", { sesion: s.esme! }); },
    async "_esme/copia.descartar"(p) { const s = sesion(p.sessionId); return llamar("copia.descartar", { sesion: s.esme! }); },
  };

  async function deCliente(m: Json): Promise<void> {
    if (m.method === undefined && m.id !== undefined) { const f = alCliente.get(m.id); alCliente.delete(m.id); f?.(m); return; }
    if (m.method === "session/cancel") { const s = sesiones.get(String(m.params?.sessionId)); if (s?.esme) await llamar("sesion.cancelar", { sesion: s.esme }).catch(() => undefined); return; }
    const f = metodos[m.method];
    if (!f) { if (m.id !== undefined) enviar({ id: m.id, error: { code: -32601, message: `método no soportado: ${m.method}` } }); return; }
    try { const result = await f(m.params ?? {}); if (m.id !== undefined) enviar({ id: m.id, result }); }
    catch (e) { if (m.id !== undefined) enviar({ id: m.id, error: { code: (e as { code?: number }).code ?? -32603, message: (e as Error).message } }); }
  }

  const divisor = new DivisorLineas(8 * 1024 * 1024, (l) => { let m: Json; try { m = JSON.parse(l); } catch { return; } void deCliente(m); }, () => undefined);
  entrada.on("data", (b: Buffer | string) => divisor.push(b));
  return { cerrar: () => servidor.cerrarConexion(c) };
}

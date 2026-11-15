// Conversión de mensajes entre el contrato de Esme (MensajeModelo) y los de pi-ai (Message).
// Pérdida conocida: al reconstruir mensajes del asistente desde Esme se pierden las firmas de razonamiento de pi.
import type { Api, AssistantMessage, JsonObject, Message, Model, ToolResultMessage, Usage } from "@earendil-works/pi-ai";
import type { MensajeModelo, Uso } from "../../contratos/index.js";

export const USO_PI_CERO: Usage = {
  input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

export function usoDePi(u: Usage): Uso {
  return { entrada: u.input, salida: u.output, cacheLeida: u.cacheRead, cacheEscrita: u.cacheWrite };
}

export function aMensajesPi(mensajes: readonly MensajeModelo[], modelo: Model<Api>): Message[] {
  const ahora = Date.now();
  return mensajes.map((m): Message => {
    if (m.rol === "usuario") return { role: "user", content: m.texto, timestamp: ahora };
    if (m.rol === "asistente") {
      const contenido: AssistantMessage["content"] = [];
      if (m.texto) contenido.push({ type: "text", text: m.texto });
      for (const l of m.llamadas) contenido.push({ type: "toolCall", id: l.id, name: l.herramienta, arguments: (l.parametros ?? {}) as JsonObject });
      return {
        role: "assistant", content: contenido, api: modelo.api, provider: modelo.provider, model: modelo.id,
        usage: USO_PI_CERO, stopReason: m.llamadas.length > 0 ? "toolUse" : "stop", timestamp: ahora,
      };
    }
    const r: ToolResultMessage = {
      role: "toolResult", toolCallId: m.idLlamada, toolName: m.herramienta,
      content: [{ type: "text", text: m.texto }], isError: m.error, timestamp: ahora,
    };
    return r;
  });
}

export function textoDe(contenido: readonly { type: string; text?: string }[]): string {
  return contenido.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

/** Mensaje de pi -> MensajeModelo, o null si no es de los que guarda la sesión de Esme. */
export function aMensajeEsme(m: { role: string }): MensajeModelo | null {
  if (m.role === "assistant") {
    const a = m as AssistantMessage;
    return {
      rol: "asistente",
      texto: textoDe(a.content as { type: string; text?: string }[]),
      llamadas: a.content.filter((c) => c.type === "toolCall").map((c) => {
        const t = c as Extract<AssistantMessage["content"][number], { type: "toolCall" }>;
        return { id: t.id, herramienta: t.name, parametros: t.arguments };
      }),
    };
  }
  if (m.role === "toolResult") {
    const r = m as ToolResultMessage;
    return { rol: "herramienta", idLlamada: r.toolCallId, herramienta: r.toolName, texto: textoDe(r.content), error: r.isError };
  }
  return null;
}

// Proveedor de Esme sobre pi-ai. El resto del harness solo ve el contrato `Proveedor`.
// La clave se resuelve en el momento de usarla, desde la variable de entorno que pide ese proveedor;
// nunca se guarda ni se imprime. Sin la variable, el flujo termina con un error en español.
import "./sin-telemetria.js";
import type { Api, Message, Model, Models, Tool } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { EventoProveedor, ModeloInfo, PeticionModelo, Proveedor } from "../../contratos/index.js";
import { COSTE_CERO, USO_CERO } from "../../contratos/index.js";
import { IDENTIDAD_ESME } from "./sin-telemetria.js";
import { aMensajesPi, usoDePi } from "./mensajes.js";

/** Variables de entorno de los proveedores más usados (tomadas de pi-ai 1.5.2). Otros: ver `variableDeClave`. */
const VARIABLES: Readonly<Record<string, string>> = {
  anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", deepseek: "DEEPSEEK_API_KEY", google: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY", groq: "GROQ_API_KEY", xai: "XAI_API_KEY", mistral: "MISTRAL_API_KEY",
  together: "TOGETHER_API_KEY", fireworks: "FIREWORKS_API_KEY", cerebras: "CEREBRAS_API_KEY", zai: "ZAI_API_KEY",
};

export function variableDeClave(idProveedor: string): string {
  return VARIABLES[idProveedor] ?? `${idProveedor.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
}

export const crearModelosPi = (): Models => builtinModels({ identity: IDENTIDAD_ESME });

export function crearProveedorPi(opciones: { idProveedor: string; models?: Models }): Proveedor {
  const models = opciones.models ?? crearModelosPi();
  const id = opciones.idProveedor;
  if (!models.getProvider(id)) throw new Error(`Proveedor desconocido en pi-ai: ${id}`);
  return {
    id: `pi:${id}`,
    autenticacion: { tipo: "clave", variableEntorno: variableDeClave(id) },
    catalogo(): readonly ModeloInfo[] {
      return models.getModels(id).map((m) => ({ id: m.id, proveedor: id, ventana: m.contextWindow, razonamiento: m.reasoning }));
    },
    async *transmitir(peticion: PeticionModelo, senal: AbortSignal): AsyncIterable<EventoProveedor> {
      const fallo = (razon: "error" | "cancelado", error: string): EventoProveedor =>
        ({ tipo: "fin", razon, uso: USO_CERO, coste: COSTE_CERO, error });
      const modelo = models.getModel(id, peticion.modelo);
      if (!modelo) { yield fallo("error", `Modelo desconocido para ${id}: ${peticion.modelo}`); return; }
      let auth;
      try { auth = await models.getAuth(modelo as Model<Api>); } catch { auth = undefined; }
      if (!auth) {
        yield fallo("error", `Falta la clave de ${id}: define la variable de entorno ${variableDeClave(id)} y vuelve a intentarlo.`);
        return;
      }
      const herramientas: Tool[] = peticion.herramientas.map((h) => ({ name: h.nombre, description: h.descripcion, parameters: h.parametros as object }));
      const mensajes: Message[] = aMensajesPi(peticion.mensajes, modelo);
      const flujo = models.streamSimple(modelo, { systemPrompt: peticion.sistema, messages: mensajes, tools: herramientas }, { signal: senal, identity: IDENTIDAD_ESME });
      for await (const e of flujo) {
        if (e.type === "text_delta") yield { tipo: "texto", delta: e.delta };
        else if (e.type === "toolcall_end") yield { tipo: "llamada", llamada: { id: e.toolCall.id, herramienta: e.toolCall.name, parametros: e.toolCall.arguments } };
        else if (e.type === "done") {
          yield { tipo: "fin", razon: e.reason === "toolUse" ? "herramientas" : e.reason === "length" ? "longitud" : "parada", uso: usoDePi(e.message.usage), coste: { moneda: "USD", total: e.message.usage.cost.total } };
        } else if (e.type === "error") {
          const u = e.error.usage;
          yield { tipo: "fin", razon: e.reason === "aborted" ? "cancelado" : "error", uso: usoDePi(u), coste: { moneda: "USD", total: u.cost.total }, error: e.error.errorMessage ?? e.reason };
        }
      }
    },
  };
}

/** Mensaje en español si falta la clave del proveedor del modelo; `undefined` si está disponible. No lee ni devuelve la clave. */
export async function mensajeSiFaltaClave(models: Models, modelo: Model<Api>): Promise<string | undefined> {
  let auth;
  try { auth = await models.getAuth(modelo); } catch { auth = undefined; }
  return auth ? undefined : `Falta la clave de ${modelo.provider}: define la variable de entorno ${variableDeClave(modelo.provider)} y vuelve a intentarlo.`;
}

// Extensión falsa: aporta una herramienta «eco». Sirve para probar el contrato de manifiesto y contribuciones.
import type { Extension, Herramienta } from "../contratos/index.js";

const eco: Herramienta<{ texto: string }> = {
  nombre: "eco",
  descripcion: "Devuelve el texto recibido.",
  parametros: { type: "object", properties: { texto: { type: "string" } }, required: ["texto"] },
  efectos: [],
  async ejecutar(a) { return { ok: true, salida: a.texto }; },
};

export const extensionFalsa: Extension = {
  manifiesto: { id: "falsa.eco", nombre: "Eco", version: "0.0.1", modo: "datos", capacidades: [] },
  activar: () => ({ herramientas: [eco as unknown as Herramienta<never>] }),
};

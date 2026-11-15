// Apaga por defecto lo que los paquetes de pi envían por su cuenta. Importar ESTE módulo antes que cualquier paquete de pi.
// Hallazgos (leyendo el código de 1.5.2): ver LEEME.md, apartado «Telemetría de pi».
//  - PI_OFFLINE=1: sin operaciones de red de arranque (versión, catálogo remoto, informe de instalación).
//  - PI_SKIP_VERSION_CHECK=1: sin consulta de versión a pi.dev.
//  - PI_TELEMETRY=0: sin el ping de instalación ni la atribución «pi» en las cabeceras.
// Solo se fijan si la persona no los definió ya.
import type { ClientIdentity } from "@earendil-works/pi-ai";

for (const [clave, valor] of [["PI_OFFLINE", "1"], ["PI_SKIP_VERSION_CHECK", "1"], ["PI_TELEMETRY", "0"]] as const) {
  if (process.env[clave] === undefined) process.env[clave] = valor;
}

/** Identidad de las peticiones: sin atribución a pi (cabeceras HTTP-Referer, X-OpenRouter-*…) y con agente de usuario propio. */
export const IDENTIDAD_ESME: ClientIdentity = {
  attribution: null,
  userAgent: { custom: "esme-harness/0.0.1" },
};

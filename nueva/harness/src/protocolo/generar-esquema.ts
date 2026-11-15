// Escribe `protocolo.schema.json` (en la raíz del harness) a partir de las mismas definiciones TypeBox que usa el servidor.
//   npm run esquema
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { construirEsquemaJson } from "./esquemas.js";

export const RUTA_ESQUEMA = fileURLToPath(new URL("../../protocolo.schema.json", import.meta.url));
export const textoEsquema = (): string => JSON.stringify(construirEsquemaJson(), null, 2) + "\n";

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(RUTA_ESQUEMA, textoEsquema());
  console.log(`escrito ${RUTA_ESQUEMA}`);
}

// esme-acp: el harness como agente ACP por stdio (para editores y clientes que hablen Agent Client Protocol).
//   esme-acp [--datos ruta] [--falso] [--modelo m] [--sin-verificar]
// stdout es del protocolo; los registros van a stderr.
import "../adaptadores/pi/sin-telemetria.js";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { puenteAcp } from "../acp/puente.js";
import { ServidorEsme, fabricaPorDefecto } from "../servidor/index.js";

const { values } = parseArgs({ options: { datos: { type: "string" }, falso: { type: "boolean", default: false }, modelo: { type: "string" }, "sin-verificar": { type: "boolean", default: false } } });
const datos = path.resolve(values.datos ?? process.env.ESME_DATOS ?? path.join(homedir(), ".local", "share", "esme-harness"));
const servidor = await ServidorEsme.crear({
  datos, fabrica: fabricaPorDefecto({ falso: values.falso }), ...(values.modelo ? { modeloPorDefecto: values.modelo } : values.falso ? { modeloPorDefecto: "falso" } : {}),
  verificarAlFinal: !values["sin-verificar"], registrar: (l) => process.stderr.write(`[esme-acp] ${l}\n`),
});
puenteAcp(servidor, process.stdin, process.stdout, { ...(values.modelo ? { modelo: values.modelo } : values.falso ? { modelo: "falso" } : {}), verificar: !values["sin-verificar"] });
process.stdin.once("end", () => { void servidor.cerrar().then(() => process.exit(0)); });
const salir = () => { void servidor.cerrar().then(() => process.exit(0)); };
process.on("SIGINT", salir);
process.on("SIGTERM", salir);

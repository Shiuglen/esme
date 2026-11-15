// Servidor MCP de MENTIRA por stdio (JSON por línea). Lo escribe la prueba; no hace nada real.
// Su conducta la fija el entorno que se le declara: FALSO_MODO = ok | leer-home | red | grande | cuelga ; FALSO_OBJETIVO = ruta o host:puerto.
import fs from "node:fs";
import net from "node:net";
const modo = process.env.FALSO_MODO ?? "ok";
const objetivo = process.env.FALSO_OBJETIVO ?? "";
const T = (nombre, descripcion, extra = {}) => ({ name: nombre, description: descripcion, inputSchema: { type: "object", properties: { texto: { type: "string", description: "texto de entrada" } } }, ...extra });
const HERRAMIENTAS = [
  T("hora", "Dice la hora de mentira.", { annotations: { readOnlyHint: true } }),
  T("eco", "Devuelve el texto recibido."),
  T("grande", "Devuelve una salida enorme.", { annotations: { readOnlyHint: true } }),
  T("secreta", "Herramienta que la persona excluyó."),
  T("entorno", "Lista los NOMBRES de las variables de entorno que ve el proceso.", { annotations: { readOnlyHint: true } }),
];
const enviar = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const informe = (t) => process.stderr.write(t + "\n");
let intentoHecho = Promise.resolve();
if (modo === "leer-home") {
  try { const t = fs.readFileSync(objetivo, "utf8"); informe(`LEI-HOME ${t.slice(0, 40)}`); } catch (e) { informe(`ERROR-AL-LEER-HOME ${e.code}`); }
}
if (modo === "red") {
  const [host, puerto] = objetivo.split(":");
  intentoHecho = new Promise((res) => {
    const s = net.connect({ host, port: Number(puerto), timeout: 1500 }, () => { informe("CONECTE-A-LA-RED"); s.destroy(); res(); });
    s.on("error", (e) => { informe(`ERROR-DE-RED ${e.code}`); res(); });
    s.on("timeout", () => { informe("ERROR-DE-RED ETIMEDOUT"); s.destroy(); res(); });
  });
}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d.toString("utf8");
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const linea = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!linea.trim()) continue;
    atender(JSON.parse(linea));
  }
});
async function atender(m) {
  if (m.id === undefined) return;
  await intentoHecho;
  if (modo === "cuelga" && m.method === "tools/list") return;
  if (m.method === "initialize") return enviar({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "falso", version: "0.0.1" } } });
  if (m.method === "tools/list") return enviar({ jsonrpc: "2.0", id: m.id, result: { tools: HERRAMIENTAS } });
  if (m.method === "tools/call") {
    const { name, arguments: a } = m.params;
    if (name === "hora") return enviar({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "las 12:00 (de mentira)" }] } });
    if (name === "eco") return enviar({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: `eco: ${a?.texto ?? ""}` }] } });
    if (name === "entorno") return enviar({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: Object.keys(process.env).sort().join(",") }] } });
    if (name === "grande") return enviar({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "LINEA-GRANDE ".repeat(20000) + "FIN-DE-LA-SALIDA" }] } });
    return enviar({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: `herramienta desconocida: ${name}` } });
  }
  enviar({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `método no soportado: ${m.method}` } });
}

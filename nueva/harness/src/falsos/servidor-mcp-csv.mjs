// Servidor MCP de MENTIRA por stdio (JSON por línea) para la demostración de «Esme crece sola»: suma una columna de un CSV por grupo.
// No toca el disco ni la red: recibe el texto del CSV como argumento.
const enviar = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const HERRAMIENTAS = [{
  name: "sumar_por_grupo",
  description: "Suma una columna numérica de un CSV agrupando por otra columna. Devuelve un JSON {grupo: total} con las claves ordenadas.",
  inputSchema: { type: "object", properties: { csv: { type: "string", description: "el texto del CSV, con cabecera" }, grupo: { type: "string", description: "columna por la que agrupar" }, valor: { type: "string", description: "columna a sumar" } }, required: ["csv", "grupo", "valor"] },
  annotations: { readOnlyHint: true },
}];
function sumar({ csv, grupo, valor }) {
  const lineas = String(csv).split(/\r?\n/).filter((l) => l.trim() !== "");
  const cab = lineas[0].split(",").map((c) => c.trim());
  const ig = cab.indexOf(grupo), iv = cab.indexOf(valor);
  if (ig < 0 || iv < 0) throw new Error(`no encuentro las columnas ${grupo} y ${valor} (hay: ${cab.join(", ")})`);
  const t = {};
  for (const l of lineas.slice(1)) { const c = l.split(","); t[c[ig].trim()] = (t[c[ig].trim()] ?? 0) + Number.parseFloat(c[iv]); }
  return JSON.stringify(Object.fromEntries(Object.entries(t).sort(([a], [b]) => a.localeCompare(b))));
}
let buf = "";
process.stdin.on("data", (d) => {
  buf += d.toString("utf8");
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const linea = buf.slice(0, i); buf = buf.slice(i + 1);
    if (linea.trim()) atender(JSON.parse(linea));
  }
});
function atender(m) {
  if (m.id === undefined) return;
  if (m.method === "initialize") return enviar({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "csv-falso", version: "0.0.1" } } });
  if (m.method === "tools/list") return enviar({ jsonrpc: "2.0", id: m.id, result: { tools: HERRAMIENTAS } });
  if (m.method === "tools/call") {
    try {
      if (m.params.name !== "sumar_por_grupo") throw new Error(`herramienta desconocida: ${m.params.name}`);
      return enviar({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: sumar(m.params.arguments ?? {}) }] } });
    } catch (e) { return enviar({ jsonrpc: "2.0", id: m.id, result: { isError: true, content: [{ type: "text", text: e.message }] } }); }
  }
  enviar({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `método no soportado: ${m.method}` } });
}

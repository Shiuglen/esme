// Sonda: hace unas llamadas al harness POR el puente (como el navegador) y enseña lo que vuelve. Uso: node scripts/sonda.mjs metodo '{"json":"params"}'
import { WebSocket } from "ws";
const PUERTO = process.env.ESME_PUERTO ?? 4747;
const ws = new WebSocket(`ws://127.0.0.1:${PUERTO}/esme`, { headers: { Origin: `http://127.0.0.1:${PUERTO}` } });
let n = 0; const esperas = new Map();
ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.id !== undefined) esperas.get(m.id)?.(m); });
const llamar = (method, params = {}) => new Promise((res) => { const id = ++n; esperas.set(id, res); ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params })); });
await new Promise((r) => ws.on("open", r));
await llamar("inicializar", { versionProtocolo: "1.0", cliente: { nombre: "sonda" }, capacidades: ["aprobaciones"] });
const [metodo, params] = process.argv.slice(2);
const r = await llamar(metodo, params ? JSON.parse(params) : {});
console.log(JSON.stringify(r.result ?? r.error, null, 1).slice(0, Number(process.env.MAX ?? 3500)));
ws.close();

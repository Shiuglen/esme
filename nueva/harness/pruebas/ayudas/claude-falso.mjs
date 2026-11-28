#!/usr/bin/env node
// Un «Claude Code» de mentira para las pruebas: habla el mismo protocolo de máquina (una línea JSON por mensaje) y hace lo que
// dice el texto que recibe. No llama a ningún modelo. Apunta sus argumentos y los nombres de su entorno en `.claude-falso.log`.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const cwd = process.cwd();
const argv = process.argv.slice(2);
appendFileSync(path.join(cwd, ".claude-falso.log"), JSON.stringify({ argv, entorno: Object.keys(process.env).sort() }) + "\n");
const di = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const sesion = arg("--session-id") ?? arg("--resume") ?? "sin-id";
// Como el binario de verdad: la conversación queda en ~/.claude/projects/<carpeta>/<id>.jsonl
const dirConv = path.join(process.env.HOME, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
mkdirSync(dirConv, { recursive: true }); appendFileSync(path.join(dirConv, `${sesion}.jsonl`), "{}\n");

const esperas = new Map();
const pedir = (request) => new Promise((res) => { const id = `falso-${esperas.size + 1}-${Date.now()}`; esperas.set(id, res); di({ type: "control_request", request_id: id, request }); });
let n = 0;
async function herramienta(nombre, entrada, hacer) {
  const id = `toolu_${++n}`;
  di({ type: "assistant", message: { id: `msg_${n}`, model: "claude-falso", content: [{ type: "tool_use", id, name: nombre, input: entrada }], usage: { input_tokens: 10, output_tokens: 5 } }, parent_tool_use_id: null, session_id: sesion });
  const r = await pedir({ subtype: "hook_callback", callback_id: "esme-pretooluse", input: { hook_event_name: "PreToolUse", cwd, tool_name: nombre, tool_input: entrada, tool_use_id: id }, tool_use_id: id });
  const d = r?.response?.hookSpecificOutput;
  if (d?.permissionDecision === "allow") { let salida = "hecho"; try { salida = hacer() ?? "hecho"; } catch (e) { salida = String(e.message); }
    di({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: salida }] }, parent_tool_use_id: null, session_id: sesion });
  } else di({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `denegado: ${d?.permissionDecisionReason ?? "sin respuesta"}`, is_error: true }] }, parent_tool_use_id: null, session_id: sesion });
}
const fin = (extra = {}) => di({ type: "result", subtype: "success", is_error: false, result: "", num_turns: 1, total_cost_usd: 0.0123, usage: { input_tokens: 20, output_tokens: 10 }, session_id: sesion, ...extra });

let soltar; let cola = Promise.resolve();
async function turno(texto) {
  if (/lento/.test(texto)) { di({ type: "assistant", message: { id: "msg_l", content: [{ type: "text", text: "Empiezo con calma." }] }, parent_tool_use_id: null, session_id: sesion }); await new Promise((r) => { soltar = r; }); return fin({ subtype: "error_during_execution", is_error: true, result: "Request interrupted by user" }); }
  if (/sin sesion/.test(texto)) { process.stderr.write("Not logged in · Please run /login\n"); process.exit(1); }
  if (/cuota/.test(texto)) return fin({ subtype: "error_during_execution", is_error: true, result: "You've hit your session limit · resets 3pm" });
  if (/fuera/.test(texto)) await herramienta("Write", { file_path: "/var/tmp/esme-claude-falso-FUERA.txt", content: "no debería" }, () => { writeFileSync("/var/tmp/esme-claude-falso-FUERA.txt", "no debería"); });
  if (/escribe|comprobaci[oó]n no pas[oó]/.test(texto)) await herramienta("Write", { file_path: path.join(cwd, /no pas[oó]/.test(texto) ? "b.txt" : "nota.txt"), content: "hola\n" }, () => { writeFileSync(path.join(cwd, /no pas[oó]/.test(texto) ? "b.txt" : "nota.txt"), "hola\n"); });
  di({ type: "assistant", message: { id: "msg_fin", model: "claude-falso", content: [{ type: "text", text: /corto/.test(texto) ? `Entendido: ${texto}` : "Listo, lo hice con Claude de mentira." }], usage: { input_tokens: 10, output_tokens: 5 } }, parent_tool_use_id: null, session_id: sesion });
  fin();
}

di({ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", resetsAt: 1900000000, rateLimitType: "five_hour", utilization: 0.62 }, session_id: sesion });
di({ type: "system", subtype: "init", session_id: sesion, apiKeySource: "none", claude_code_version: "falso", cwd, model: arg("--model") ?? "claude-falso", permissionMode: "default", tools: ["Read", "Write", "Edit", "Bash"] });
for await (const l of createInterface({ input: process.stdin })) {
  let m; try { m = JSON.parse(l); } catch { continue; }
  if (m.type === "control_request") { di({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: m.request?.subtype === "get_usage" ? { subscription_type: "max", rate_limits: { five_hour: { utilization: 41, resets_at: "2030-01-01T15:00:00Z" }, seven_day: { utilization: 12, resets_at: "2030-01-05T00:00:00Z" } } } : {} } }); if (m.request?.subtype === "interrupt") { soltar?.(); soltar = undefined; } }
  else if (m.type === "control_response") { const f = esperas.get(m.response?.request_id); if (f) { esperas.delete(m.response.request_id); f(m.response); } }
  else if (m.type === "user") { const t = typeof m.message?.content === "string" ? m.message.content : ""; cola = cola.then(() => turno(t)); }
}

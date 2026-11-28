#!/usr/bin/env node
// Un programa ACP de mentira (como `opencode acp` o `gemini --acp`) para las pruebas: JSON-RPC por stdio, una línea por mensaje.
// Hace lo que dice el texto que recibe y apunta lo que le llega en `.acp-falso.log`. No llama a ningún modelo.
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const cwd = process.cwd();
const apunta = (o) => appendFileSync(path.join(cwd, ".acp-falso.log"), JSON.stringify(o) + "\n");
apunta({ arranque: process.argv.slice(2), entorno: Object.keys(process.env).sort() });
const di = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
const esperas = new Map(); let n = 0; let cancelar; let sid = "ses_falsa_1";
const pedir = (method, params) => new Promise((res) => { const id = `a${++n}`; esperas.set(id, res); di({ id, method, params }); });
const avisa = (update) => di({ method: "session/update", params: { sessionId: sid, update } });

async function herramienta(kind, rawInput, hacer) {
  const toolCallId = `tc${++n}`;
  avisa({ sessionUpdate: "tool_call", toolCallId, title: kind, kind, status: "pending", rawInput: {} });
  const r = await pedir("session/request_permission", { sessionId: sid, toolCall: { toolCallId, kind, title: kind, status: "pending", rawInput, locations: rawInput.filePath ? [{ path: rawInput.filePath }] : [] },
    options: [{ optionId: "si", name: "Allow", kind: "allow_once" }, { optionId: "siempre", name: "Always", kind: "allow_always" }, { optionId: "no", name: "Reject", kind: "reject_once" }] });
  if (r?.outcome?.outcome === "selected" && r.outcome.optionId === "si") {
    avisa({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress", rawInput });
    let salida = "hecho"; try { salida = hacer() ?? "hecho"; } catch (e) { salida = String(e.message); }
    avisa({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", rawOutput: { output: salida } });
  } else avisa({ sessionUpdate: "tool_call_update", toolCallId, status: "failed", rawInput, rawOutput: { error: "permiso denegado" } });
}

async function prompt(texto) {
  apunta({ prompt: texto });
  if (/lento/.test(texto)) {
    avisa({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Empiezo con calma." } });
    await new Promise((res) => { cancelar = res; });
    return { stopReason: "cancelled" };
  }
  if (/fuera/.test(texto)) await herramienta("edit", { filePath: "/var/tmp/esme-acp-FUERA.txt", content: "no" }, () => { writeFileSync("/var/tmp/esme-acp-FUERA.txt", "no"); });
  if (/escribe/.test(texto)) await herramienta("edit", { filePath: path.join(cwd, "nota.txt"), content: "hola\n" }, () => { writeFileSync(path.join(cwd, "nota.txt"), "hola\n"); });
  for (const t of ["Listo, ", "lo hice con ACP de mentira. ", /lento|escribe|fuera/.test(texto) ? "" : `Me dijiste: ${texto.slice(-60)}`]) avisa({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  avisa({ sessionUpdate: "usage_update", used: 100, size: 1000, cost: { amount: 0, currency: "USD" } });
  return { stopReason: "end_turn", usage: { totalTokens: 30, inputTokens: 20, outputTokens: 10 } };
}

for await (const l of createInterface({ input: process.stdin })) {
  let m; try { m = JSON.parse(l); } catch { continue; }
  if (m.method === undefined && m.id !== undefined) { const f = esperas.get(m.id); if (f) { esperas.delete(m.id); f(m.result); } continue; }
  const ok = (result) => di({ id: m.id, result });
  if (m.method === "initialize") ok({ protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: "Falso", version: "0" } });
  else if (m.method === "session/new") { apunta({ nueva: true }); ok({ sessionId: sid, configOptions: [{ id: "model", category: "model", currentValue: "x/y" }] }); }
  else if (m.method === "session/load") { sid = m.params.sessionId; apunta({ retomada: sid }); avisa({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "TEXTO VIEJO QUE NO DEBE SALIR" } }); ok({}); }
  else if (m.method === "session/set_config_option") { apunta({ modelo: m.params.value }); if (/no-existe/.test(m.params.value)) di({ id: m.id, error: { code: -32602, message: "unknown model" } }); else ok({ configOptions: [] }); }
  else if (m.method === "session/prompt") void prompt(m.params.prompt.map((b) => b.text ?? "").join("")).then(ok);
  else if (m.method === "session/cancel") { apunta({ cancelado: true }); cancelar?.(); cancelar = undefined; }
  else if (m.id !== undefined) di({ id: m.id, error: { code: -32601, message: "no existe" } });
}

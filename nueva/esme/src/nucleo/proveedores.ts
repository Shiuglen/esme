// Los proveedores, con su logo real (@lobehub/icons-static-svg, MIT). El dibujo es de ellos: solo se usa para decir de quién es una IA (uso nominativo), sin
// alterarlo, sin mezclarlo con la marca de esme y sin insinuar que respalden a Esme. Dentro de la interfaz va en monocromo; el color de marca solo en su ficha.
import claude from "@lobehub/icons-static-svg/icons/claude.svg?url";
import claudeColor from "@lobehub/icons-static-svg/icons/claude-color.svg?url";
import openai from "@lobehub/icons-static-svg/icons/openai.svg?url";
import codexColor from "@lobehub/icons-static-svg/icons/codex-color.svg?url";
import gemini from "@lobehub/icons-static-svg/icons/gemini.svg?url";
import geminiColor from "@lobehub/icons-static-svg/icons/gemini-color.svg?url";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek.svg?url";
import deepseekColor from "@lobehub/icons-static-svg/icons/deepseek-color.svg?url";
import grok from "@lobehub/icons-static-svg/icons/grok.svg?url";
import xai from "@lobehub/icons-static-svg/icons/xai.svg?url";
import qwen from "@lobehub/icons-static-svg/icons/qwen.svg?url";
import qwenColor from "@lobehub/icons-static-svg/icons/qwen-color.svg?url";
import mistral from "@lobehub/icons-static-svg/icons/mistral.svg?url";
import mistralColor from "@lobehub/icons-static-svg/icons/mistral-color.svg?url";
import kimi from "@lobehub/icons-static-svg/icons/kimi.svg?url";
import kimiColor from "@lobehub/icons-static-svg/icons/kimi-color.svg?url";
import openrouter from "@lobehub/icons-static-svg/icons/openrouter.svg?url";
import openrouterColor from "@lobehub/icons-static-svg/icons/openrouter-color.svg?url";
import ollama from "@lobehub/icons-static-svg/icons/ollama.svg?url";

export type Proveedor = {
  id: string; nombre: string; de: string; mono: string; color: string; ids: string[]; buscar: string; clave?: { ejemplo: string; formato: RegExp } | undefined;
  suscripcion?: string; local?: boolean;
};
export const PROVEEDORES: Proveedor[] = [
  { id: "claude", nombre: "Claude", de: "Anthropic", mono: claude, color: claudeColor, ids: ["anthropic", "claude-code"], buscar: "anthropic/", clave: { ejemplo: "sk-ant-…", formato: /^sk-ant-[A-Za-z0-9_-]{20,}$/ }, suscripcion: "Claude Code con tu cuenta" },
  { id: "openai", nombre: "OpenAI · Codex", de: "OpenAI", mono: openai, color: codexColor, ids: ["openai"], buscar: "openai/", clave: { ejemplo: "sk-…", formato: /^sk-[A-Za-z0-9_-]{20,}$/ }, suscripcion: "Codex con tu cuenta de ChatGPT" },
  { id: "gemini", nombre: "Gemini", de: "Google", mono: gemini, color: geminiColor, ids: ["google"], buscar: "google/", clave: { ejemplo: "AIza…", formato: /^AIza[A-Za-z0-9_-]{30,}$/ }, suscripcion: "Gemini CLI con tu cuenta de Google" },
  { id: "deepseek", nombre: "DeepSeek", de: "DeepSeek", mono: deepseek, color: deepseekColor, ids: ["deepseek"], buscar: "deepseek/", clave: { ejemplo: "sk-…", formato: /^sk-[A-Za-z0-9]{20,}$/ } },
  { id: "grok", nombre: "Grok", de: "xAI", mono: grok, color: xai, ids: ["xai"], buscar: "xai/", clave: { ejemplo: "xai-…", formato: /^xai-[A-Za-z0-9]{20,}$/ } },
  { id: "qwen", nombre: "Qwen", de: "Alibaba", mono: qwen, color: qwenColor, ids: ["qwen-token-plan", "qwen-token-plan-individual"], buscar: "qwen", clave: { ejemplo: "sk-…", formato: /^sk-[A-Za-z0-9]{20,}$/ } },
  { id: "mistral", nombre: "Mistral", de: "Mistral AI", mono: mistral, color: mistralColor, ids: ["mistral"], buscar: "mistral/", clave: { ejemplo: "una clave de 32 letras y números", formato: /^[A-Za-z0-9]{32}$/ } },
  { id: "kimi", nombre: "Kimi", de: "Moonshot AI", mono: kimi, color: kimiColor, ids: ["moonshotai", "kimi-coding"], buscar: "kimi", clave: { ejemplo: "sk-…", formato: /^sk-[A-Za-z0-9]{20,}$/ } },
  { id: "openrouter", nombre: "OpenRouter", de: "OpenRouter", mono: openrouter, color: openrouterColor, ids: ["openrouter"], buscar: "openrouter/", clave: { ejemplo: "sk-or-…", formato: /^sk-or-[A-Za-z0-9_-]{20,}$/ } },
  { id: "ollama", nombre: "Ollama", de: "En tu computadora", mono: ollama, color: ollama, ids: ["ollama"], buscar: "ollama", local: true },
];
/** De quién es una IA. Si el proveedor no lo dice (va por OpenRouter o por OpenCode), se saca de su nombre. */
const MARCA: readonly [RegExp, string][] = [[/claude|anthropic/i, "claude"], [/deepseek/i, "deepseek"], [/grok|x-ai/i, "grok"], [/gemini|gemma|google/i, "gemini"], [/gpt|openai|codex/i, "openai"], [/qwen/i, "qwen"], [/mistral/i, "mistral"], [/kimi|moonshot/i, "kimi"]];
export const proveedorDe = (idModelo: string, idProveedor?: string): Proveedor | undefined => {
  const porMarca = MARCA.find(([r]) => r.test(idModelo));
  if (porMarca) return PROVEEDORES.find((p) => p.id === porMarca[1]);
  if (idProveedor) return PROVEEDORES.find((p) => p.ids.includes(idProveedor));
  const primero = idModelo.split("/")[0]!;
  return PROVEEDORES.find((p) => p.ids.includes(primero));
};
const ENSAYO: Record<string, string> = {
  falso: "Ensayo A", "falso:nota": "Ensayo con nota", "falso:aprende": "Ensayo que se corrige", "falso:lento": "Ensayo lento", "falso:fuera": "Ensayo que pide permiso",
};
export const esEnsayo = (id: string) => id.startsWith("falso");
/** Claude por su programa oficial, con tu plan: «Claude Haiku», «Claude Sonnet»… (el programa elige la versión vigente). */
const CLAUDE_CON_TU_PLAN = /^claude-code\/([a-z]+)$/;
export const esConTuPlan = (id: string) => CLAUDE_CON_TU_PLAN.test(id);
const CASA: Readonly<Record<string, string>> = { deepseek: "DeepSeek", gpt: "GPT", glm: "GLM", lfm: "LFM", qwen: "Qwen", openai: "OpenAI", ai: "AI", vl: "VL" };
/** El nombre de una IA como lo diría una persona: «DeepSeek V4.1 Flash», «Grok 4.20», «Gemini 4 Neon», «Nemotron 3 Ultra». */
export const nombreModelo = (id: string): string => {
  const c = CLAUDE_CON_TU_PLAN.exec(id);
  if (c) return `Claude ${c[1]![0]!.toUpperCase()}${c[1]!.slice(1)}`;
  if (ENSAYO[id]) return ENSAYO[id]!;
  const ultimo = id.split("/").slice(-1)[0]!.replace(/:free$/, "").replace(/-free$/, "");
  const palabras = ultimo.split("-").filter((t) => t !== "" && !/^(\d+(\.\d+)?b|a\d+b|it|preview|latest)$/i.test(t));
  return palabras.map((t) => CASA[t.toLowerCase()] ?? (/^v?\d/.test(t) ? t.toUpperCase().replace(/^V/, "V") : t[0]!.toUpperCase() + t.slice(1))).join(" ") || ultimo;
};
/** Cómo se paga esa IA, en dos palabras (para la lista donde eliges quién lo hace). */
export const comoSePaga = (id: string): string => {
  if (esEnsayo(id)) return "de ensayo";
  if (esConTuPlan(id)) return "con tu plan";
  if (/free$/.test(id)) return "gratis";
  if (id.startsWith("opencode-cli/")) return "con tu cuenta de OpenCode";
  return "con tu clave";
};

/**
 * A quién pasa un encargo cuando la persona pide «que lo intente otra». Una IA de verdad se releva con otra de verdad (nunca con una
 * de ensayo): la que más veces llegó a «comprobado» con esta persona y, a igualdad, la siguiente de la lista.
 */
export function otraIA(modelos: readonly { id: string; estadistica?: { comprobadas: number } }[], actual: string): string | undefined {
  const candidatas = modelos.filter((m) => m.id !== actual && esEnsayo(m.id) === esEnsayo(actual));
  return [...candidatas].sort((a, b) => (b.estadistica?.comprobadas ?? 0) - (a.estadistica?.comprobadas ?? 0))[0]?.id;
}

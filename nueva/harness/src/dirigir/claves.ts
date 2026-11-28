// Las claves de proveedores del archivo privado de la persona (`<datos>/claves.env`, una por línea: `OPENROUTER_API_KEY=…`), el mismo que
// usa la app. Solo se aceptan variables de proveedores conocidos (un archivo así no puede cambiar PATH ni nada más) y lo que ya esté en
// el entorno manda. Nunca se imprime ni se devuelve el valor: solo los NOMBRES de las variables que se cargaron.
import { readFile } from "node:fs/promises";
import path from "node:path";

const ADMITIDAS = new Set(["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "DEEPSEEK_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "XAI_API_KEY", "MISTRAL_API_KEY", "GROQ_API_KEY"]);

/** Parsea el texto del archivo y devuelve lo que se pondría (sin tocar el entorno). */
export function clavesDeTexto(texto: string, env: NodeJS.ProcessEnv): Record<string, string> {
  const r: Record<string, string> = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(linea);
    if (!m || !ADMITIDAS.has(m[1]!)) continue;
    const valor = m[2]!.replace(/^(['"])(.*)\1$/, "$2");
    if (valor !== "" && !(typeof env[m[1]!] === "string" && env[m[1]!]!.trim() !== "")) r[m[1]!] = valor;
  }
  return r;
}

/** Carga las claves del archivo en `env`. Devuelve los nombres cargados (nunca los valores). Sin archivo, no hace nada. */
export async function cargarClaves(datos: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const texto = await readFile(path.join(datos, "claves.env"), "utf8").catch(() => undefined);
  if (texto === undefined) return [];
  const claves = clavesDeTexto(texto, env);
  for (const [k, v] of Object.entries(claves)) env[k] = v;
  return Object.keys(claves);
}

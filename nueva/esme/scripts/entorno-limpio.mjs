// Qué entorno recibe el harness y qué IAs tienen clave puesta. Nunca se lee, guarda ni imprime el VALOR de una clave: solo si existe.
// Si Esme se abre desde una sesión de Claude Code, las variables de ESA sesión no son las claves de la persona: se quitan, para que
// ninguna tarea de Esme gaste por la cuenta de la sesión que la lanzó.
export const DE_LA_SESION = ["ANTHROPIC_BASE_URL", "CLAUDE_CODE_MESSAGING_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"];
/** La variable de entorno de cada proveedor (los mismos nombres que usa el harness en `adaptadores/pi/proveedor.ts`). */
export const VARIABLE_DE = {
  anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", deepseek: "DEEPSEEK_API_KEY", google: "GEMINI_API_KEY", openrouter: "OPENROUTER_API_KEY",
  xai: "XAI_API_KEY", mistral: "MISTRAL_API_KEY", groq: "GROQ_API_KEY",
};

export function entornoLimpio(env) {
  const limpio = { ...env };
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) for (const v of DE_LA_SESION) delete limpio[v];
  return limpio;
}
/** Los proveedores con clave puesta en ese entorno (solo sus nombres). */
export const clavesPuestas = (env) => Object.entries(VARIABLE_DE).filter(([, v]) => typeof env[v] === "string" && env[v].trim() !== "").map(([k]) => k);

/**
 * Las claves del archivo privado de la persona (`claves.env`, una por línea: `OPENROUTER_API_KEY=…`). Solo se aceptan variables
 * de proveedores conocidos (un archivo así no puede cambiar PATH ni nada más) y lo que ya esté en el entorno manda.
 */
export function clavesDeArchivo(texto, env) {
  const admitidas = new Set(Object.values(VARIABLE_DE));
  const fuera = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(linea);
    if (!m || !admitidas.has(m[1])) continue;
    const valor = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (valor !== "" && !(typeof env[m[1]] === "string" && env[m[1]].trim() !== "")) fuera[m[1]] = valor;
  }
  return fuera;
}

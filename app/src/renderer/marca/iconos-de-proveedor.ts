// El icono de marca de cada proveedor: el nombre del fichero en @lobehub/icons-static-svg (MIT). Se eligió midiendo: de
// 34 nombres que Esme necesita, esa colección trae 33 y simple-icons 15 (sin OpenAI, Gemini, Grok, Mistral ni Groq).
// Los de un solo color usan `currentColor` y siguen el tema; los «-color» traen el color de la marca.
export const ICONO_DE_PROVEEDOR: Readonly<Record<string, string>> = {
  claude: 'claude-color', chatgpt: 'openai', gemini: 'gemini-color', grok: 'grok', copilot: 'githubcopilot', qwen: 'qwen-color',
  cursor: 'cursor', kimi: 'kimi-color', mistral: 'mistral-color', zai: 'zai',
  'clave:openrouter': 'openrouter', 'clave:deepseek': 'deepseek-color', 'clave:groq': 'groq', 'clave:together': 'together-color',
  'clave:fireworks': 'fireworks-color', 'clave:cerebras': 'cerebras-color', 'clave:perplexity': 'perplexity-color', 'clave:opencode-zen': 'opencode',
}

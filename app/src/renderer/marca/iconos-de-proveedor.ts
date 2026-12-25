// El icono de marca de cada proveedor: el nombre del fichero en @lobehub/icons-static-svg (MIT). Se eligió midiendo: de
// 34 nombres que Esme necesita, esa colección trae 33 y simple-icons 15 (sin OpenAI, Gemini, Grok, Mistral ni Groq).
// Los de un solo color usan `currentColor` y siguen el tema; los «-color» traen el color de la marca.
export const ICONO_DE_PROVEEDOR: Readonly<Record<string, string>> = {
  claude: 'claude-color', chatgpt: 'openai', gemini: 'gemini-color', grok: 'grok', copilot: 'githubcopilot', qwen: 'qwen-color',
  cursor: 'cursor', kimi: 'kimi-color', mistral: 'mistral-color', zai: 'zai',
  'clave:openrouter': 'openrouter', 'clave:deepseek': 'deepseek-color', 'clave:groq': 'groq', 'clave:together': 'together-color',
  'clave:fireworks': 'fireworks-color', 'clave:cerebras': 'cerebras-color', 'clave:perplexity': 'perplexity-color', 'clave:opencode-zen': 'opencode',
}

// Las del catálogo de models.dev (13-nov): 108 de sus 237 proveedores tienen la marca de su empresa en la colección. Se
// eligieron por su id (con y sin «-color», sin «-ai») y a mano las que se llaman distinto (Moonshot, SiliconCloud,
// Xiaomi MiMo, Bedrock, IBM, ByteDance, Zhipu); las demás salen con su inicial. Se cargan solo al verse.
export const ICONO_DEL_CATALOGO: Readonly<Record<string, string>> = {
  ai21: 'ai21', aihubmix: 'aihubmix-color', aimlapi: 'aimlapi', alibaba: 'alibaba-color',
  'alibaba-cn': 'alibaba-color', 'alibaba-coding-plan': 'alibaba-color', 'alibaba-coding-plan-cn': 'alibaba-color',
  'alibaba-token-plan': 'alibaba-color', 'alibaba-token-plan-cn': 'alibaba-color', 'amazon-bedrock': 'bedrock-color',
  anthropic: 'anthropic', arcee: 'arcee-color', azure: 'azure-color', baseten: 'baseten',
  byteplus: 'bytedance-color', cerebras: 'cerebras-color', chutes: 'chutes', 'cline-pass': 'cline',
  'cloudflare-ai-gateway': 'cloudflare-color', 'cloudflare-workers-ai': 'cloudflare-color', cohere: 'cohere-color',
  commandcode: 'commandcode', crusoe: 'crusoe-color', deepinfra: 'deepinfra-color', deepseek: 'deepseek-color',
  digitalocean: 'digitalocean', elevenlabs: 'elevenlabs', empiriolabs: 'empiriolabs-color',
  'fireworks-ai': 'fireworks-color', friendli: 'friendli', 'github-copilot': 'github', gmicloud: 'gmicloud',
  google: 'google-color', 'google-vertex': 'google-color', 'google-vertex-anthropic': 'google-color',
  greenpt: 'greenpt-color', groq: 'groq', huggingface: 'huggingface-color', inception: 'inception',
  inceptron: 'inceptron-color', inference: 'inference', 'kimi-code-plan-cn': 'kimi-color',
  'kimi-code-plan-global': 'kimi-color', klingai: 'kling-color', liquid: 'liquid', llmgateway: 'llmgateway',
  'llmgateway-providers': 'llmgateway', lmstudio: 'lmstudio', longcat: 'longcat-color', meta: 'meta-color',
  minimax: 'minimax-color', 'minimax-cn': 'minimax-color', 'minimax-cn-coding-plan': 'minimax-color',
  'minimax-coding-plan': 'minimax-color', mistral: 'mistral-color', modelscope: 'modelscope-color',
  moonshotai: 'moonshot', 'moonshotai-cn': 'moonshot', morph: 'morph-color', nebius: 'nebius', nova: 'nova-color',
  'novita-ai': 'novita-color', nvidia: 'nvidia-color', ollama: 'ollama', 'ollama-cloud': 'ollama', openai: 'openai',
  opencode: 'opencode', 'opencode-go': 'opencode', openrouter: 'openrouter-color', perplexity: 'perplexity-color',
  'perplexity-agent': 'perplexity-color', poe: 'poe-color', poolside: 'poolside-color', 'qiniu-ai': 'qiniu-color',
  reflection: 'reflection-color', sakana: 'sakana-color', sambanova: 'sambanova-color', sensenova: 'sensenova-color',
  siliconflow: 'siliconcloud-color', 'siliconflow-cn': 'siliconcloud-color', 'snowflake-cortex': 'snowflake-color',
  stepfun: 'stepfun-color', 'stepfun-ai': 'stepfun-color', 'stepfun-ai-step-plan': 'stepfun-color',
  'stepfun-step-plan': 'stepfun-color', submodel: 'submodel-color', 'tencent-coding-plan': 'tencent-color',
  'tencent-token-plan': 'tencent-color', 'tencent-tokenhub': 'tencent-color', togetherai: 'together-color',
  upstage: 'upstage-color', venice: 'venice-color', vercel: 'vercel', vllm: 'vllm-color',
  volcengine: 'volcengine-color', 'volcengine-coding-plan': 'volcengine-color', wandb: 'wandb-color', watsonx: 'ibm',
  xai: 'xai', xiaomi: 'xiaomimimo', 'xiaomi-token-plan-ams': 'xiaomimimo', 'xiaomi-token-plan-cn': 'xiaomimimo',
  'xiaomi-token-plan-sgp': 'xiaomimimo', zai: 'zai', 'zai-coding-plan': 'zai', zenmux: 'zenmux',
  zhipuai: 'zhipu-color', 'zhipuai-coding-plan': 'zhipu-color',
}

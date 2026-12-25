// Catálogo de motores por suscripción que hablan ACP y su detección en el equipo. Esme no guarda tokens: cada uno inicia sesión por su cuenta.
export type Cumplimiento = 'permitido' | 'tolerado' | 'requiere-aprobacion'
export type MotorACP = { id: string; nombre: string; binarios: string[]; args: string[]; cumplimiento: Cumplimiento; nota: string; verificado: string; login: string }

/** Claude Code oficial por su protocolo de stdio: un proceso que escucha turnos y cuenta todo en JSON por líneas. */
export const ARGS_CLAUDE_CLI = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose']

const F = '2026-10-12'
// Probado el 24-oct con el binario instalado y el SDK de ACP del Taller (initialize + session/new en entorno limpio).
const P = '2026-10-24'
export const MOTORES_ACP: MotorACP[] = [
  { id: 'copilot', nombre: 'GitHub Copilot', binarios: ['copilot'], args: ['--acp'], cumplimiento: 'permitido', verificado: F,
    nota: '`copilot --acp` (stdio por defecto) según docs.github.com; no instalado aquí.', login: 'Inicia sesión con tu cuenta de GitHub en el propio copilot (/login).' },
  { id: 'cursor', nombre: 'Cursor', binarios: ['cursor-agent', 'agent'], args: ['acp'], cumplimiento: 'permitido', verificado: F,
    nota: '`agent acp` según cursor.com/docs/cli/acp; el binario se llama `agent` (alias `cursor-agent`, sin verificar). No instalado aquí.', login: 'Ejecuta `agent login` una vez con tu cuenta de Cursor.' },
  { id: 'opencode', nombre: 'OpenCode', binarios: ['opencode'], args: ['acp'], cumplimiento: 'permitido', verificado: F,
    nota: '`opencode acp` confirmado con `opencode acp --help` en este equipo.', login: 'Ejecuta `opencode auth login` y elige tu proveedor o suscripción.' },
  { id: 'gemini', nombre: 'Gemini CLI', binarios: ['gemini'], args: ['--acp'], cumplimiento: 'permitido', verificado: P,
    nota: '`gemini --acp` (0.65.0) responde por ACP; ofrece entrar con oauth-personal (tu cuenta de Google, con nivel gratuito), clave de Gemini, Vertex o pasarela. Sin entrar, la sesión dice que falta la clave.', login: 'Pulsa «Entrar» y elige tu cuenta de Google (o ejecuta `gemini` una vez y entra con Google).' },
  { id: 'goose', nombre: 'Goose', binarios: ['goose'], args: ['acp'], cumplimiento: 'permitido', verificado: F,
    nota: 'Subcomando `goose acp` sin verificar (la doc consultada no respondió y el binario no está instalado).', login: 'Configura el proveedor con `goose configure`.' },
  { id: 'kimi', nombre: 'Kimi CLI', binarios: ['kimi'], args: ['acp'], cumplimiento: 'permitido', verificado: F,
    nota: 'Subcomando `kimi acp` sin verificar (la doc consultada no respondió y el binario no está instalado).', login: 'Ejecuta `kimi` y usa /login con tu cuenta de Kimi.' },
  { id: 'qwen', nombre: 'Qwen Code', binarios: ['qwen'], args: ['--acp'], cumplimiento: 'permitido', verificado: P,
    nota: '`qwen --acp` (0.26.1) responde por ACP; por ACP solo ofrece entrar con una clave compatible con OpenAI. La entrada gratuita (Qwen OAuth) se hace una vez en su terminal: sin ella, la sesión pide autenticarse.', login: 'Ejecuta `qwen` una vez en una terminal y entra con Qwen OAuth (gratis), o pon una clave compatible con OpenAI.' },
  { id: 'vibe', nombre: 'Mistral Vibe', binarios: ['vibe-acp', 'vibe'], args: [], cumplimiento: 'permitido', verificado: F,
    nota: 'Binario `vibe-acp` sin verificar (la doc consultada no respondió y no está instalado).', login: 'Ejecuta `vibe --setup` con tu clave o cuenta de Mistral.' },
  { id: 'cline', nombre: 'Cline', binarios: ['cline'], args: ['--acp'], cumplimiento: 'permitido', verificado: F,
    nota: '`cline --acp` confirmado con `cline --help` en este equipo.', login: 'Ejecuta `cline auth` con tu cuenta o proveedor.' },
  { id: 'codex', nombre: 'Codex (adaptador)', binarios: ['codex-acp'], args: [], cumplimiento: 'tolerado', verificado: F,
    nota: 'Adaptador `@agentclientprotocol/codex-acp` (el repo zed-industries/codex-acp está archivado; `npx @zed-industries/codex-acp` aún funciona). Nombre del binario sin verificar; no instalado aquí.', login: 'Inicia sesión con tu suscripción de ChatGPT en Codex (`codex login`).' },
  { id: 'claude-code', nombre: 'Claude Code', binarios: ['claude'], args: ARGS_CLAUDE_CLI, cumplimiento: 'permitido', verificado: '2026-11-08',
    nota: 'El binario oficial `claude`, sin modificar, con tu propia sesión en tu ordenador: es lo que la política de Anthropic permite para usar tu suscripción desde otra app. Esme lo lanza en la copia de la tarea con `-p` y stream-json, y te pasa sus permisos. Flags comprobados con `claude --help` (2.1.319); falta la prueba con una cuenta de verdad.', login: 'Ejecuta `claude` una vez en una terminal y entra con tu cuenta de Claude (/login).' },
  { id: 'claude', nombre: 'Claude (adaptador)', binarios: ['claude-agent-acp'], args: [], cumplimiento: 'requiere-aprobacion', verificado: P,
    nota: 'Adaptador oficial `@agentclientprotocol/claude-agent-acp` (0.95.0, binario `claude-agent-acp`): responde por ACP y abre sesión con tus modelos, pero para trabajar necesita tu cuenta en el Claude Code oficial — la sesión de la app de escritorio de Claude no se comparte con otros procesos. Solo con el login del propio usuario y el binario oficial; para distribuirlo hay que pedir aprobación a Anthropic.', login: 'Inicia sesión con tu cuenta de Claude en el Claude Code oficial (`claude /login`).' },
]

export async function detectarMotores(which: (bin: string) => Promise<string | null>): Promise<(MotorACP & { instalado: boolean; ruta?: string })[]> {
  const buscar = async (bin: string) => { try { return await which(bin) } catch { return null } }
  return Promise.all(MOTORES_ACP.map(async (m) => {
    for (const b of m.binarios) { const ruta = await buscar(b); if (ruta) return { ...m, instalado: true, ruta } }
    return { ...m, instalado: false }
  }))
}

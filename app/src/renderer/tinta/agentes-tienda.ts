// Los agentes de la Tienda: lo que la gente publica para que tu equipo trabaje con ellos.
//
// Un agente es un producto como una piel, pero en vez de vestirse se USA. No duplicamos la lista de agentes: el
// registro de ACP (main/motores/catalogo-registry.ts) ya sabe de cada uno su nombre, su repositorio y cómo se
// instala y se lanza. Aquí solo se dice CUÁLES te interesan y POR QUÉ, para que la Tienda los presente como
// catálogo (con su comando, sus herramientas y su ejemplo) en vez de una lista suelta.
//
// El contenido es DATOS, nunca código: el comando es una plantilla con {carpeta} y {tarea} que se rellenan al
// instalar. La app no ejecuta nada sin que tú lo pidas.
export type AgenteTienda = {
  /** El id en el registro de ACP: el mismo que usa el Taller para lanzarlo. */
  id: string
  nombre: string
  autor: string
  descripcion: string
  etiquetas: string[]
  version: number
  /** El comando con el que se lanza. {carpeta} = la copia aislada, {tarea} = lo que hay que hacer. */
  comando: string
  /** Las herramientas que necesita (MCP, ejecutables…). Si faltan, la Tienda lo dice antes de instalar. */
  herramientas?: string[]
  /** Un ejemplo de lo que sabe hacer: lo que se lee en la ficha. */
  ejemplo?: string
}

export const AGENTES_TIENDA: AgenteTienda[] = [
  {
    id: 'opencode',
    nombre: 'OpenCode',
    autor: 'SST',
    descripcion: 'El agente de terminal que lee el repo, edita ficheros y corre pruebas. El más versátil para construir.',
    etiquetas: ['código', 'terminal', 'general'],
    version: 1,
    comando: 'opencode -p "{tarea}"',
    herramientas: ['node', 'git'],
    ejemplo: '«Arregla el test que falla y deja la suite en verde»',
  },
  {
    id: 'claude-acp',
    nombre: 'Claude Code',
    autor: 'Anthropic',
    descripcion: 'El agente de Anthropic para la terminal: lee, edita y explica. Fuerte con refactors grandes.',
    etiquetas: ['código', 'terminal', 'refactor'],
    version: 1,
    comando: 'claude -p "{tarea}"',
    herramientas: ['node', 'git'],
    ejemplo: '«Mueve este módulo a la arquitectura nueva y deja los tests»',
  },
  {
    id: 'codex-acp',
    nombre: 'Codex',
    autor: 'OpenAI',
    descripcion: 'El agente de OpenAI para la terminal. Preciso con los cambios mecánicos y con el formato.',
    etiquetas: ['código', 'terminal', 'mecánico'],
    version: 1,
    comando: 'codex exec "{tarea}"',
    herramientas: ['node', 'git'],
    ejemplo: '«Renombra estas funciones y actualiza las llamadas»',
  },
  {
    id: 'gemini',
    nombre: 'Gemini CLI',
    autor: 'Google',
    descripcion: 'El agente de Google para la terminal. Contexto enorme: bueno para leer repos enteros.',
    etiquetas: ['código', 'terminal', 'contexto'],
    version: 1,
    comando: 'gemini -p "{tarea}"',
    herramientas: ['node', 'git'],
    ejemplo: '«Explora este repo y dime dónde vive la lógica de permisos»',
  },
  {
    id: 'qwen-code',
    nombre: 'Qwen Code',
    autor: 'Alibaba',
    descripcion: 'El agente de Alibaba para la terminal. Multi-modelo: puede razonar o apurar.',
    etiquetas: ['código', 'terminal', 'multimodelo'],
    version: 1,
    comando: 'qwen -p "{tarea}"',
    herramientas: ['node', 'git'],
    ejemplo: '«Escribe los tests que le faltan a este módulo»',
  },
]

// El registro de ACP y la detección local nombran distinto a tres agentes: el Taller encuentra «claude» por el programa
// claude-agent-acp, y el registro lo llama «claude-acp». Lo mismo Codex y Qwen. Sin este cruce, la Tienda ofrecería
// instalar lo que ya tienes.
export const EQUIVALENTE_LOCAL: Readonly<Record<string, string>> = { 'claude-acp': 'claude', 'codex-acp': 'codex', 'qwen-code': 'qwen' }

/** Qué motor de tu equipo es este agente de la Tienda: el del registro si está instalado; si no, el equivalente que ya
 *  tienes; si no, el del registro sin instalar, pero solo si Esme sabe instalarlo (trae su instalación npm). null si tu
 *  equipo no lo conoce o no sabe instalarlo: ofrecer «Instalar» para algo que siempre falla es prometer en falso. */
export function motorDeTuEquipo(idTienda: string, motores: readonly { id: string; instalado: boolean; instalacion?: string | null }[]): { id: string; instalado: boolean } | null {
  const mismo = motores.find((x) => x.id === idTienda)
  if (mismo?.instalado) return { id: mismo.id, instalado: true }
  const local = EQUIVALENTE_LOCAL[idTienda]
  const equivalente = local ? motores.find((x) => x.id === local && x.instalado) : undefined
  if (equivalente) return { id: equivalente.id, instalado: true }
  return mismo?.instalacion ? { id: mismo.id, instalado: false } : null
}

/** Lo que salió del catálogo y no debe volver aunque lo traiga un catálogo firmado publicado antes de quitarlo. */
export const RETIRADOS: ReadonlySet<string> = new Set(['esme-cerebro'])

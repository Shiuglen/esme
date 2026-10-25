// Reparar una llamada mal hecha antes de gastar una vuelta (de Cline, Goose y el AI SDK; prácticas). Esme habla con
// modelos que aprendieron con las herramientas de otros agentes: llaman `read_file` en vez de leer, mandan `file_path` en
// vez de ruta, números como texto, JSON entre vallas de código. Aquí se arregla lo inequívoco, en local y sin otra llamada
// al modelo. Los esquemas que ve el modelo siguen limpios: la tolerancia vive aquí, solo cuando una llamada falla.

// Los nombres de otros agentes (Gemini CLI, OpenCode, Claude Code, Cline, Codex…) → los de Esme.
const NOMBRES: Record<string, string> = {
  read_file: 'leer', read: 'leer', view: 'leer', open_file: 'leer', cat: 'leer',
  write_file: 'escribir', write: 'escribir', create_file: 'escribir',
  edit_file: 'editar', edit: 'editar', replace: 'editar', str_replace: 'editar', str_replace_editor: 'editar', replace_in_file: 'editar',
  run_shell_command: 'ejecutar', bash: 'ejecutar', shell: 'ejecutar', execute_command: 'ejecutar', run_command: 'ejecutar', terminal: 'ejecutar',
  search_file_content: 'buscar', grep: 'buscar', search: 'buscar', search_files: 'buscar', ripgrep: 'buscar',
  list_directory: 'listar', ls: 'listar', list_files: 'listar', list: 'listar',
  recall: 'recordar', second_opinion: 'consultar', ask_models: 'consultar',
}
// Los parámetros de cada herramienta propia: una clave ajena solo se renombra hacia uno que la herramienta tiene de verdad.
const PARAMS: Record<string, { claves: string[]; numeros?: string[]; logicos?: string[] }> = {
  leer: { claves: ['ruta', 'desde', 'limite'], numeros: ['desde', 'limite'] },
  listar: { claves: ['ruta'] },
  buscar: { claves: ['patron', 'ruta'] },
  escribir: { claves: ['ruta', 'contenido'] },
  editar: { claves: ['ruta', 'viejo', 'nuevo', 'todas'], logicos: ['todas'] },
  ejecutar: { claves: ['orden'] },
  consultar: { claves: ['pregunta', 'contexto'] },
}
const ALIAS: Record<string, string> = {
  file_path: 'ruta', filePath: 'ruta', path: 'ruta', filename: 'ruta', file: 'ruta', absolute_path: 'ruta', dir_path: 'ruta', directory: 'ruta',
  old_string: 'viejo', oldString: 'viejo', old_str: 'viejo', search: 'viejo',
  new_string: 'nuevo', newString: 'nuevo', new_str: 'nuevo', replace: 'nuevo',
  replace_all: 'todas', replaceAll: 'todas',
  command: 'orden', cmd: 'orden',
  pattern: 'patron', regex: 'patron',
  content: 'contenido', contents: 'contenido', text: 'contenido',
  offset: 'desde', start_line: 'desde', startLine: 'desde', line: 'desde',
  limit: 'limite', lines: 'limite',
  question: 'pregunta', prompt: 'pregunta', context: 'contexto',
}

/** El JSON tal cual, o arreglado (sin vallas de código, sin comas de más); undefined si ni así lo es. */
function leerJson(s: string): unknown {
  try { return JSON.parse(s) } catch { /* se intenta arreglar */ }
  const sinVallas = s.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1')
  try { return JSON.parse(sinVallas.replace(/,(\s*[}\]])/g, '$1')) } catch { return undefined }
}

function normalizar(o: Record<string, unknown>, p: { claves: string[]; numeros?: string[]; logicos?: string[] }): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) {
    if (v === null) continue   // null es «no lo mando»
    const clave = p.claves.includes(k) ? k : ALIAS[k] && p.claves.includes(ALIAS[k]) ? ALIAS[k] : k
    if (clave !== k && clave in o) continue   // si vino la propia, manda la propia
    let x = v
    if (p.numeros?.includes(clave) && typeof x === 'string' && /^\d+$/.test(x.trim())) x = Number(x)
    if (p.logicos?.includes(clave) && typeof x === 'string' && /^(true|false)$/i.test(x.trim())) x = x.trim().toLowerCase() === 'true'
    out[clave] = x
  }
  return out
}

/** La llamada arreglada, o null si no hay nada inequívoco que arreglar (entonces el error le llega al modelo, como siempre). */
export function repararLlamada(c: { toolName: string; input: string }, nombres: string[]): { toolName: string; input: string } | null {
  const nombre = nombres.includes(c.toolName) ? c.toolName : NOMBRES[c.toolName] ?? NOMBRES[c.toolName.toLowerCase()]
  if (!nombre || !nombres.includes(nombre)) return null
  const entrada = leerJson(c.input)
  if (entrada === undefined) return null
  const p = PARAMS[nombre]
  const sale = p && entrada && typeof entrada === 'object' && !Array.isArray(entrada) ? normalizar(entrada as Record<string, unknown>, p) : entrada
  const input = JSON.stringify(sale)
  let original: string | undefined
  try { original = JSON.stringify(JSON.parse(c.input)) } catch { original = undefined }
  if (nombre === c.toolName && input === original) return null   // nada que arreglar
  return { toolName: nombre, input }
}

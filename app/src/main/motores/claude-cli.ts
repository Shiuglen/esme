// Claude Code tal cual: el binario oficial `claude`, sin modificar, con la sesión de quien lo usa en su propio equipo.
// Es el camino que la política de Anthropic permite para usar una suscripción (Pro o Max) desde otra app: nada de
// Agent SDK ni de adaptadores que pidan la cuenta por su cuenta. Esme lo lanza en la copia de la tarea con su protocolo
// de stdio (`-p` con stream-json de entrada y de salida), traduce lo que cuenta a eventos del Taller y contesta sus
// permisos con el mismo diálogo que el resto de motores.
import { avisarLimite } from '../conexiones/avisos'
import { deClaude } from '../conexiones/ventanas'
import { spawn as spawnReal } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SesionMotor } from '../taller/taller'
import { cuotaAgotada, necesitaSesion } from '../taller/fallos'
import { ARGS_CLAUDE_CLI } from './acp-motores'
import { razonamientoDeConfig } from '../esfuerzo/niveles'
import { GENOMA_BASE } from '../genoma/genoma'
import { esfuerzoClaudeCode } from '../esfuerzo/proveedores'
import { cuentaDeClaude, type UsoClaude } from './claude-uso'
import { abrirSesionACP, type EstadoCuenta, entornoDelAgente, type EventoMotor, type OpcionConfig, ordenDe, probarCuenta } from './sesion-acp'

export { ARGS_CLAUDE_CLI }

/** ¿Este motor es el Claude Code oficial por su protocolo de stdio (y no un agente ACP)? */
export const esClaudeCli = (comando: string, args: string[]): boolean =>
  /^claude(\.exe|\.cmd)?$/i.test(comando.split(/[\\/]/).pop() ?? '') && args.includes('--input-format') && args.includes('stream-json')

const MODELOS: OpcionConfig = { id: 'model', nombre: 'Modelo', actual: 'default', valores: [
  { id: 'default', nombre: 'El de tu plan' }, { id: 'opus', nombre: 'Opus' }, { id: 'sonnet', nombre: 'Sonnet' }, { id: 'haiku', nombre: 'Haiku' }] }

/** Las herramientas nativas de Claude Code con las que trabaja una tarea del Taller: ejecutar (y leer o parar lo que
 *  corre de fondo), los ficheros, entender el código, la red y cargar las herramientas de la mente. Van también los
 *  nombres de otras versiones y de Windows: el binario ignora el que no conoce.
 *  Se enumera lo que entra, y no lo que sobra, porque lo que sobra no depende de Esme. Medido el 12-nov en el portátil
 *  de operador, con la misma versión del binario: la justa de entonces (todo menos subagentes y flujos) pesaba 19.764 fichas
 *  abierta desde el escritorio y 36.381 abierta desde dentro de otra sesión de Claude, que le deja sus variables de
 *  entorno y con ellas el binario anuncia además herramientas de claude.ai (publicar artefactos, sincronizar diseños,
 *  mandar a un proyecto). Enumerando son 15.203 y 15.445.
 *  `ToolSearch` se queda aunque nadie lo llame: con él, las demás viajan solo con su nombre; sin él, la mochila pesa
 *  2.158 fichas más. Las cifras, en docs/resultados/2026-11-12-herramientas-justas.md.
 *  La lista sale del genoma (genoma/genoma.ts): una variante puede quitar las que no hagan falta, o añadir las de buscar
 *  con nombre, nunca otra. */
export const HERRAMIENTAS_DE_TRABAJO: string[] = GENOMA_BASE.herramientas.deTrabajo
/** Buscar con herramienta propia. En Linux y macOS el binario busca desde `Bash` y no las ofrece: nombrarlas allí las
 *  añade, 1.562 fichas por llamada en el portátil de operador. En Windows se nombran por si el binario busca con ellas: no
 *  se ha podido mirar. */
export const BUSCAR_CON_NOMBRE: string[] = GENOMA_BASE.herramientas.buscarConNombre

/** Lo que una tarea del Taller no puede atender aunque el binario lo traiga. Es el plan B de la lista de arriba:
 *  - `Agent` y `Workflow`: los subagentes y los flujos de la cuenta.
 *  - `AskUserQuestion`: Esme contesta cada permiso con un sí o un no, así que la pregunta saldría «aprobada» y sin
 *    respuesta. Sin ella, el modelo pregunta en su texto y la persona le contesta en el turno siguiente.
 *  - `CronCreate`, `CronDelete`, `CronList`, `ScheduleWakeup` y `Monitor`: dejan trabajo para después, y lo que Claude
 *    Code empieza por su cuenta cae fuera de los turnos que el Taller cuenta, enseña y deja aplicar.
 *  - `EnterWorktree` y `ExitWorktree`: la tarea ya trabaja en una copia aislada; otro árbol se lleva los cambios adonde
 *    el Taller no mira.
 *  - `EnterPlanMode` y `ExitPlanMode`: paran la tarea a esperar un visto bueno que llega como un permiso más.
 *  - `PushNotification` y `SendMessage`: avisan fuera de Esme.
 *  Es una valla, no un gen: no está en el genoma, y ninguna variante la mueve. */
export const FUERA_DE_LA_TAREA = ['Agent', 'Workflow', 'AskUserQuestion', 'CronCreate', 'CronDelete', 'CronList', 'EnterPlanMode', 'ExitPlanMode',
  'EnterWorktree', 'ExitWorktree', 'Monitor', 'PushNotification', 'ScheduleWakeup', 'SendMessage']

/** La mochila con la que se abre Claude Code. La justa lleva la mente de Esme y las herramientas de trabajo, y deja
 *  fuera los conectores y las skills de la cuenta y todo lo demás que traiga el binario. Los ajustes, los ganchos y el
 *  CLAUDE.md de la persona se quedan. Con la completa, Claude Code se abre con todo lo suyo.
 *  `deTrabajo`: la lista del genoma activo. Lo que esté al otro lado de la valla no viaja aunque llegue en ella: el
 *  genoma ya no lo deja entrar, y aquí se mira otra vez porque esto es lo que de verdad abre el binario. */
export const mochilaJusta = (plataforma: string = process.platform, deTrabajo: readonly string[] = HERRAMIENTAS_DE_TRABAJO): string[] => {
  const lista = deTrabajo.filter((n) => !FUERA_DE_LA_TAREA.includes(n))
  const buscar = plataforma === 'win32' ? BUSCAR_CON_NOMBRE.filter((n) => !lista.includes(n)) : []
  return ['--strict-mcp-config', '--disable-slash-commands', '--tools', [...lista, ...buscar].join(',')]
}
export const MOCHILA_JUSTA = mochilaJusta()
/** La justa sin enumerar: solo quita lo que el Taller no puede atender. Es la que se usa si el binario no reconoce por
 *  su nombre las herramientas de trabajo (un cambio de nombre en una versión nueva): más pesada, pero la tarea trabaja. */
export const MOCHILA_SIN_LISTA = ['--strict-mcp-config', '--disable-slash-commands', '--disallowedTools', FUERA_DE_LA_TAREA.join(',')]
/** Lo que solo quiere una respuesta (la prueba de cuenta) se abre sin ninguna herramienta: no las va a llamar. */
export const SIN_HERRAMIENTAS = ['--strict-mcp-config', '--disable-slash-commands', '--tools', '']
/** ¿Anuncia el binario con qué ejecutar, leer, editar y escribir? Sin eso no hay tarea. */
export const llevaLoBasico = (anunciadas: string[]): boolean =>
  [['Bash', 'PowerShell'], ['Read'], ['Edit'], ['Write']].every((una) => una.some((n) => anunciadas.includes(n)))
const MOCHILA: OpcionConfig = { id: 'mochila', nombre: 'Mochila', actual: 'justa', valores: [
  { id: 'justa', nombre: 'Mochila justa' }, { id: 'completa', nombre: 'Mochila completa' }] }
const mochilaDe = (config: Record<string, string>): string => (config.mochila === 'completa' ? 'completa' : 'justa')
/** El esfuerzo de la tarea en el valor de `--effort` (esfuerzo/proveedores.ts); sin nivel, Claude Code usa el suyo. */
const esfuerzoDe = (config: Record<string, string>): string | null => esfuerzoClaudeCode(razonamientoDeConfig(config))

const CLASES: Record<string, string> = { Read: 'read', Write: 'edit', Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Bash: 'execute',
  BashOutput: 'execute', KillShell: 'execute', Grep: 'search', Glob: 'search', LS: 'search', WebFetch: 'fetch', WebSearch: 'fetch', TodoWrite: 'think' }
const claseDe = (herramienta: string): string => CLASES[herramienta] ?? 'other'

type Bloque = { type?: string; text?: string; thinking?: string; id?: string; name?: string; input?: Record<string, unknown>
  tool_use_id?: string; content?: unknown; is_error?: boolean }
type Linea = { type?: string; subtype?: string; session_id?: string; tools?: unknown; message?: { id?: string; usage?: UsoClaude; content?: Bloque[] | string }
  parent_tool_use_id?: string | null
  is_error?: boolean; result?: string; usage?: Record<string, number | undefined>; request_id?: string
  request?: { subtype?: string; tool_name?: string; input?: Record<string, unknown>; tool_use_id?: string }
  response?: { subtype?: string; request_id?: string } }

const rutasDe = (input?: Record<string, unknown>): string[] =>
  ['file_path', 'notebook_path', 'path'].map((k) => input?.[k]).filter((v): v is string => typeof v === 'string')

// Lo que la herramienta hace de verdad: la orden, el fichero, la búsqueda o la dirección. null si no sabemos leerlo.
const accionDe = (nombre: string, input?: Record<string, unknown>): string | null => {
  if (typeof input?.command === 'string') return `${nombre}: ${input.command}`
  const ruta = rutasDe(input)[0]
  if (ruta) return `${nombre} ${ruta}`
  if (typeof input?.pattern === 'string') return `${nombre} «${input.pattern}»`
  if (typeof input?.url === 'string') return `${nombre} ${input.url}`
  return null
}
// Lo que el modelo dice que hace. Lo escribe el modelo: puede no casar con la orden, así que nunca la sustituye.
const descripcionDe = (input?: Record<string, unknown>): string | null =>
  typeof input?.description === 'string' && input.description.trim() ? input.description.trim() : null

const tituloDe = (nombre: string, input?: Record<string, unknown>): string =>
  (accionDe(nombre, input) ?? descripcionDe(input) ?? nombre).slice(0, 200)

const MAX_ENTRADA_PERMISO = 2000, MAX_ACCION_PERMISO = 4000
// La acción entera cuando no sabemos leerla: el nombre de la herramienta y su entrada, sin lo que el modelo dice de ella.
const entradaDe = (nombre: string, input?: Record<string, unknown>): string => {
  const { description: _, ...resto } = input ?? {}
  return Object.keys(resto).length ? `${nombre} ${JSON.stringify(resto)}` : nombre
}
/** La acción de un permiso, sin lo que el modelo dice de ella: de aquí saca el instinto su huella (instinto/huella.ts).
 *  Entera; si es enorme, su principio y un resumen del resto, para que dos acciones distintas nunca sean la misma. */
export const accionPermisoDe = (nombre: string, input?: Record<string, unknown>): string => {
  const accion = accionDe(nombre, input) ?? entradaDe(nombre, input)
  return accion.length <= MAX_ACCION_PERMISO ? accion : `${accion.slice(0, MAX_ACCION_PERMISO)} #${createHash('sha256').update(accion).digest('hex').slice(0, 16)}`
}
/** El título del permiso: la orden o el fichero real, entero (lo peligroso suele ir al final), y lo que dice el modelo solo de apoyo. */
export const tituloPermisoDe = (nombre: string, input?: Record<string, unknown>): string => {
  let accion = accionDe(nombre, input)
  if (!accion) {
    const entrada = entradaDe(nombre, input), json = entrada.slice(nombre.length + 1)
    accion = json.length <= MAX_ENTRADA_PERMISO ? entrada
      : `${nombre} ${json.slice(0, MAX_ENTRADA_PERMISO)}… (y ${json.length - MAX_ENTRADA_PERMISO} caracteres más)`
  }
  const dice = descripcionDe(input)
  return dice ? `${accion} · el modelo dice: «${dice.slice(0, 200)}»` : accion
}

const textoDe = (c: unknown): string => (typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((x) => (typeof (x as Bloque)?.text === 'string' ? (x as Bloque).text : '')).join('') : '')

const MAX_SALIDA = 2000
/** La salida de una herramienta, recortada por el medio: el principio dice qué se lanzó y el final cómo acabó (el resumen
 *  de unas pruebas va al final, y con solo el principio el recibo no lo vería). */
export const salidaCorta = (s: string): string =>
  (s.length <= MAX_SALIDA ? s : `${s.slice(0, MAX_SALIDA / 2)}\n…\n${s.slice(-(MAX_SALIDA / 2 - 3))}`)

/** Traduce una línea de stream-json a eventos del Taller. Puro: el estado que hace falta (qué herramienta es cuál) va
 *  en `nombres`, que la sesión guarda. Lo que no se entiende se ignora: el binario puede contar más cosas en el futuro. */
export function traducirLinea(l: Linea, nombres: Map<string, string>): EventoMotor[] {
  const bloques = Array.isArray(l.message?.content) ? l.message!.content as Bloque[] : []
  if (l.type === 'assistant') {
    const eventos: EventoMotor[] = []
    for (const b of bloques) {
      if (b.type === 'text' && b.text) eventos.push({ tipo: 'texto', texto: b.text })
      else if (b.type === 'thinking' && b.thinking) eventos.push({ tipo: 'pensamiento', texto: b.thinking })
      else if (b.type === 'tool_use' && b.id && b.name) {
        nombres.set(b.id, b.name)
        const rutas = rutasDe(b.input)
        // la orden entera de lo que ejecuta: el título la recorta a 200 letras, y el recibo necesita ver si acaba en una tubería
        const orden = claseDe(b.name) === 'execute' ? ordenDe(b.input) : undefined
        eventos.push({ tipo: 'herramienta', id: b.id, nombre: b.name, titulo: tituloDe(b.name, b.input), estado: 'in_progress', clase: claseDe(b.name), ...(rutas.length ? { rutas } : {}), ...(orden ? { orden } : {}) })
      }
    }
    return eventos
  }
  if (l.type === 'user') {
    return bloques.filter((b) => b.type === 'tool_result' && b.tool_use_id).map((b) => {
      const nombre = nombres.get(b.tool_use_id!) ?? 'herramienta'
      const detalle = salidaCorta(textoDe(b.content))
      return { tipo: 'herramienta', id: b.tool_use_id!, nombre, clase: claseDe(nombre), estado: b.is_error ? 'failed' : 'completed', ...(detalle ? { detalle } : {}) }
    })
  }
  if (l.type === 'result' && l.usage) {
    const u = l.usage
    return [{ tipo: 'uso', entrada: u.input_tokens ?? 0, salida: u.output_tokens ?? 0,
      ...(u.cache_read_input_tokens != null ? { cacheLectura: u.cache_read_input_tokens } : {}),
      ...(u.cache_creation_input_tokens != null ? { cacheEscritura: u.cache_creation_input_tokens } : {}) }]
  }
  return []
}

/** El motivo con el que acaba un turno, como el `stopReason` de ACP; o el error que lo tumbó, con las palabras del
 *  binario («Please run /login», «usage limit»…) para que el Taller sepa si hay que entrar, relevar o reintentar. */
export function finDeTurno(l: Linea, cancelado: boolean): { motivo: string } | { error: string } {
  if (cancelado) return { motivo: 'cancelled' }
  if (l.subtype === 'error_max_turns') return { motivo: 'max_turn_requests' }
  if (l.is_error || (l.subtype && l.subtype !== 'success')) return { error: (l.result || l.subtype || 'Claude Code acabó con un error.').trim() }
  return { motivo: 'end_turn' }
}

type Opciones = { comando: string; args: string[]; cwd: string; env?: Record<string, string>; permitidas?: string[]
  config?: Record<string, string>; mcp?: { nombre: string; url: string; token: string; cabeceras?: Record<string, string> }
  soloResponde?: boolean   // lo que se abre para una respuesta y nada más: va sin herramientas, elija la persona la mochila que elija
  herramientas?: readonly string[]   // las de trabajo del genoma activo (genoma/genoma.ts); sin ellas, las de la base
  alEvento(e: EventoMotor): void
  alPedirPermiso(p: { titulo: string; opciones: { id: string; nombre: string; tipo: string }[]; clase?: string; accion?: string }): Promise<string | 'cancelar'>
  lanzar?: typeof spawnReal }

const OPCIONES_PERMISO = [{ id: 'si', nombre: 'Sí', tipo: 'allow_once' }, { id: 'siempre', nombre: 'Sí, en toda esta tarea', tipo: 'allow_always' },
  { id: 'no', nombre: 'No', tipo: 'reject_once' }]

/** Abre Claude Code en la copia. Un solo proceso para toda la tarea; si muere o hay que cambiar de modelo, el siguiente
 *  turno lo vuelve a abrir con `--resume` y la conversación sigue donde iba. */
export async function abrirSesionClaudeCli(o: Opciones): Promise<SesionMotor> {
  const lanzar = o.lanzar ?? spawnReal
  const config: Record<string, string> = { ...(o.config ?? {}) }
  const nombres = new Map<string, string>()
  const cuenta = cuentaDeClaude()
  const siempre = new Set<string>()
  let sesionId: string | null = null
  let hijo: ReturnType<typeof spawnReal> | null = null
  let resto = ''
  let turno: { resolver(m: string): void; rechazar(e: Error): void; cancelado: boolean } | null = null
  let cerrada = false
  let modeloDelHijo = 'default'
  let esfuerzoDelHijo: string | null = null
  let mochilaDelHijo = 'justa'
  let conLista = true                    // la justa enumera las herramientas mientras el binario las reconozca
  let enumerado = false                  // ¿el proceso en marcha se abrió enumerándolas?
  let sesionAlAbrir: string | null = null
  let enCurso: string | null = null      // lo que se le preguntó en el turno en marcha, por si hay que repetirlo
  const relevados = new WeakSet<object>()   // procesos que Esme cerró para abrir otro: su cierre no es el fin de ningún turno

  // La mente de Esme como servidor MCP, en un fichero propio fuera de la copia (no entra en el diff) y solo legible por ti.
  let rutaMcp: string | null = null
  if (o.mcp) {
    rutaMcp = join(tmpdir(), `esme-mcp-${randomUUID()}.json`)
    writeFileSync(rutaMcp, JSON.stringify({ mcpServers: { [o.mcp.nombre]: { type: 'http', url: o.mcp.url, headers: { ...o.mcp.cabeceras, Authorization: `Bearer ${o.mcp.token}` } } } }), { mode: 0o600 })
    chmodSync(rutaMcp, 0o600)
  }

  const escribir = (obj: unknown) => { hijo?.stdin?.write(`${JSON.stringify(obj)}\n`) }
  const decir = (texto: string) => escribir({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: texto }] } })
  const relevar = () => { const viejo = hijo; hijo = null; if (viejo) { relevados.add(viejo); try { viejo.kill() } catch { /* ya muerto */ } } }

  const responderPermiso = async (l: Linea) => {
    const r = l.request!
    const herramienta = r.tool_name ?? 'herramienta'
    let permitido = siempre.has(herramienta)
    if (!permitido) {
      const elegido = await o.alPedirPermiso({ titulo: tituloPermisoDe(herramienta, r.input), opciones: OPCIONES_PERMISO, clase: claseDe(herramienta), accion: accionPermisoDe(herramienta, r.input) }).catch(() => 'cancelar')
      if (elegido === 'siempre') siempre.add(herramienta)
      permitido = elegido === 'si' || elegido === 'siempre'
    }
    escribir({ type: 'control_response', response: { subtype: 'success', request_id: l.request_id,
      response: permitido ? { behavior: 'allow', updatedInput: r.input ?? {} } : { behavior: 'deny', message: 'La persona no lo permitió.' } } })
  }

  const alLinea = (texto: string) => {
    let l: Linea
    try { l = JSON.parse(texto) as Linea } catch { return }
    // El binario anuncia sus herramientas al abrir. Si pidiéndolas por su nombre falta lo básico, es que alguna ha
    // cambiado de nombre: se reabre sin enumerar, se repite la pregunta y esta sesión ya no vuelve a enumerar.
    if (l.type === 'system' && l.subtype === 'init' && enumerado && Array.isArray(l.tools) && !llevaLoBasico(l.tools as string[])) {
      conLista = false; sesionId = sesionAlAbrir
      relevar(); abrir()
      if (turno && enCurso !== null) decir(enCurso)
      return
    }
    if (l.session_id) sesionId = l.session_id
    if (l.type === 'control_request' && l.request?.subtype === 'can_use_tool') { void responderPermiso(l); return }
    if (l.type === 'control_request') {   // otra petición que Esme no atiende: se contesta para que el binario no espere
      escribir({ type: 'control_response', response: { subtype: 'error', request_id: l.request_id, error: 'Esme no atiende esta petición.' } })
      return
    }
    // lo que el programa dice de tu plan (cuánto llevas, cuándo se renueva) se guarda para el panel de conexiones
    const limite = deClaude(l, Date.now())
    if (limite) { avisarLimite('claude', limite); return }
    // el uso de cada llamada va en su línea `assistant`; con él, el `result` sale en el idioma del turno (claude-uso.ts)
    if (l.type === 'assistant') cuenta.llamada(l.message?.id, l.message?.usage, l.parent_tool_use_id != null)
    for (const e of traducirLinea(l, nombres)) o.alEvento(e.tipo === 'uso' && l.usage ? { tipo: 'uso', ...cuenta.cierre(l.usage) } : e)
    if (l.type === 'result' && turno) {
      const t = turno; turno = null
      const fin = finDeTurno(l, t.cancelado)
      if ('error' in fin) t.rechazar(new Error(fin.error)); else t.resolver(fin.motivo)
    }
  }

  const abrir = () => {
    const modelo = config.model && config.model !== 'default' ? config.model : null
    const justa = o.herramientas ? mochilaJusta(process.platform, o.herramientas) : MOCHILA_JUSTA
    // Sin --permission-prompt-tool stdio, Claude Code deniega solo lo que pide permiso y nunca manda can_use_tool:
    // la tarea acababa «lista» sin cambiar nada (medido con 2.1.319 en el portátil de operador).
    const args = [...o.args, ...(o.args.includes('--permission-mode') ? [] : ['--permission-mode', 'default']),
      '--permission-prompt-tool', 'stdio', ...(o.soloResponde ? SIN_HERRAMIENTAS : mochilaDe(config) !== 'justa' ? [] : conLista ? justa : MOCHILA_SIN_LISTA),
      ...(modelo ? ['--model', modelo] : []), ...(esfuerzoDe(config) ? ['--effort', esfuerzoDe(config)!] : []), ...(sesionId ? ['--resume', sesionId] : []),
      ...(rutaMcp ? ['--mcp-config', rutaMcp] : [])]
    const h = lanzar(o.comando, args, { cwd: o.cwd, env: entornoDelAgente(o), stdio: ['pipe', 'pipe', 'pipe'] })
    cuenta.abrir(!!sesionId)
    hijo = h; resto = ''; modeloDelHijo = config.model ?? 'default'; mochilaDelHijo = mochilaDe(config); esfuerzoDelHijo = esfuerzoDe(config)
    enumerado = !o.soloResponde && mochilaDelHijo === 'justa' && conLista; sesionAlAbrir = sesionId
    let errores = ''
    h.stdin?.on('error', () => {})
    h.stderr?.on('data', (d: Buffer) => { errores = (errores + d.toString('utf8')).slice(-2000) })
    h.stdout?.on('data', (d: Buffer) => {
      if (relevados.has(h)) return   // lo que aún diga un proceso relevado no es de la conversación en marcha
      resto += d.toString('utf8')
      let i: number
      while ((i = resto.indexOf('\n')) >= 0) { const linea = resto.slice(0, i).trim(); resto = resto.slice(i + 1); if (linea) alLinea(linea) }
    })
    const alMorir = (e?: Error) => {
      if (relevados.has(h)) return   // lo cerró Esme para abrir otro: el turno en marcha es del que lo sustituye
      if (hijo === h) hijo = null
      if (turno) { const t = turno; turno = null
        if (t.cancelado) t.resolver('cancelled')
        else t.rechazar(e ?? new Error(errores.trim() || 'Claude Code se cerró sin terminar el turno.')) }
    }
    h.on('error', (e) => alMorir(e))
    h.on('close', () => alMorir())
  }

  const cerrar = () => {
    cerrada = true
    try { hijo?.stdin?.end() } catch { /* ya cerrado */ }
    try { hijo?.kill() } catch { /* ya muerto */ }
    hijo = null
    if (rutaMcp) { try { rmSync(rutaMcp, { force: true }) } catch { /* nada que borrar */ } rutaMcp = null }
  }

  const anunciar = () => o.alEvento({ tipo: 'opciones', opciones: [{ ...MODELOS, actual: config.model ?? 'default' }, { ...MOCHILA, actual: mochilaDe(config) }] })
  anunciar()

  return {
    configurar: async (id, valor) => {
      config[id] = valor
      if (id === 'model' || id === 'mochila') anunciar()
    },
    preguntar: (texto) => new Promise<string>((resolver, rechazar) => {
      if (cerrada) { rechazar(new Error('La sesión de Claude Code está cerrada.')); return }
      if (turno) { rechazar(new Error('Claude Code ya está con un turno.')); return }
      // el modelo, la mochila y el esfuerzo se eligen al abrir: si cambiaron, se reabre la misma conversación con los nuevos
      if (hijo && ((config.model ?? 'default') !== modeloDelHijo || mochilaDe(config) !== mochilaDelHijo || esfuerzoDe(config) !== esfuerzoDelHijo)) relevar()
      if (!hijo) abrir()
      turno = { resolver, rechazar, cancelado: false }; enCurso = texto
      decir(texto)
    }),
    cancelar: async () => {
      if (!turno || !hijo) return
      turno.cancelado = true
      escribir({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } })
      // si en tres segundos no cierra el turno, se corta el proceso; el siguiente turno lo reabre con --resume
      const h = hijo
      setTimeout(() => { if (turno?.cancelado && hijo === h) { try { h.kill('SIGINT') } catch { /* ya muerto */ } } }, 3000).unref?.()
    },
    cerrar,
  }
}

/** Lo que abre cualquier motor. `herramientas` solo lo lee Claude Code: ACP no tiene mochila que elegir. */
type AbrirOpciones = Parameters<typeof abrirSesionACP>[0] & { herramientas?: readonly string[] }

/** Abre la sesión de cualquier motor: Claude Code por su stdio, el resto por ACP. */
export const abrirSesionMotor = (o: AbrirOpciones): Promise<SesionMotor> =>
  (esClaudeCli(o.comando, o.args) ? abrirSesionClaudeCli(o) : abrirSesionACP(o))

/** La prueba de cuenta de Claude Code: una pregunta de una palabra en una carpeta vacía, como la de ACP. */
export async function probarCuentaMotor(o: Parameters<typeof probarCuenta>[0], plazoMs = 60_000): Promise<EstadoCuenta> {
  if (!esClaudeCli(o.comando, o.args)) return probarCuenta(o, plazoMs)
  const inicio = Date.now()
  let s: SesionMotor | null = null
  let reloj: NodeJS.Timeout | undefined
  try {
    s = await abrirSesionClaudeCli({ ...o, soloResponde: true, alEvento: () => {}, alPedirPermiso: async () => 'cancelar' })
    const tarde = new Promise<never>((_, rej) => { reloj = setTimeout(() => rej(new Error(`Claude Code no respondió en ${Math.round(plazoMs / 1000)} s.`)), plazoMs) })
    await Promise.race([s.preguntar('Responde solo con la palabra: ok'), tarde])
    return { estado: 'lista', ms: Date.now() - inicio }
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    if (cuotaAgotada(motivo)) return { estado: 'sin-cuota', motivo }
    if (necesitaSesion(motivo)) return { estado: 'entrar', motivo, metodos: [] }
    return { estado: 'no-arranca', motivo }
  } finally { clearTimeout(reloj); s?.cerrar() }
}

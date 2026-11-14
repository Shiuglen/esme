import { claveRechazada, cuotaAgotada, necesitaSesion } from '../taller/fallos'
import { gratisDeOtroProveedor } from '../taller/gratis'
import { enjaular } from './jaula'
// Cliente ACP sobre stdio (ClientSideConnection del SDK): abre un motor, traduce sus eventos y reenvía permisos.
import { spawn as spawnReal } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import { isAbsolute, relative } from 'node:path'
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION, type McpServer, type SessionConfigOption, type SessionNotification } from '@agentclientprotocol/sdk'
import { deseadaConEsfuerzo } from '../esfuerzo/proveedores'

export type OpcionConfig = { id: string; nombre: string; actual: string; valores: { id: string; nombre: string; descripcion?: string }[] }   // solo las de tipo 'select'

export type EventoMotor =
  | { tipo: 'texto'; texto: string } | { tipo: 'pensamiento'; texto: string }
  // `orden`: lo que una herramienta de ejecutar lanza, entero (el título y el detalle lo recortan): de ahí sale el recibo (taller/recibo.ts)
  | { tipo: 'herramienta'; id: string; titulo?: string; estado?: string; clase?: string; nombre?: string; rutas?: string[]; detalle?: string; orden?: string; diff?: { ruta: string; antes?: string; despues: string }[] }
  | { tipo: 'plan'; pasos: { texto: string; estado: string }[] }
  | { tipo: 'contexto'; usado: number; total: number; coste?: { cantidad: number; moneda: string } }
  | { tipo: 'opciones'; opciones: OpcionConfig[] }
  | { tipo: 'usuario'; texto: string } | { tipo: 'fin'; motivo: string; ms: number; tokens?: { entrada: number; salida: number; pensamiento: number }; plan?: Partial<Record<'5h' | 'semana' | 'dia' | 'mes' | 'limite', number>> } | { tipo: 'fallo'; mensaje: string } | { tipo: 'reintento'; ms: number; motivo: string } | { tipo: 'aprobado'; titulo: string; clase?: string }   // solo los emite el runtime del Taller, nunca la sesión ACP
  // modo: el idioma del informe, si el motor lo sabe (si no, lo adivina taller/uso.ts); «acumulado» es de la sesión del
  // motor: una sesión nueva empieza de cero. llamadas: las que hizo al modelo en este informe. base: lo que leyó la
  // primera llamada de la tarea, antes de trabajar (la mochila). contexto: lo que leyó la última (la conversación de
  // ahora). cacheMin: cuánto vive la caché donde el motor la escribe.
  | { tipo: 'uso'; entrada: number; salida: number; pensamiento?: number; cacheLectura?: number; cacheEscritura?: number
      modo?: 'acumulado' | 'turno'; llamadas?: number; base?: number; contexto?: number; cacheMin?: number }
  // lo que la mente le pasó al motor antes de su primera pregunta; `primero`, el recuerdo más cercano («Me acuerdo: …»)
  | { tipo: 'herencia'; tokens: number; recuerdos: number; primero?: { texto: string; cuando: string; fuente: string }
      /** Las tareas de antes parecidas a esta que la IA recibió: cómo acabaron y lo que les corregiste (taller/herencia.ts). */
      parecidas?: { tarea: string; titulo: string; desenlace: string; quien?: string; donde?: string; correcciones?: string[] }[] }
  // «Aprendí: …»: lo que entró en tu mente al acabar (solo el Taller). Con `tema` es un hecho con casilla; `antes` es lo que
  // valía en esa casilla y pasó a la historia; `aclarar`: choca con algo que ya se daba por cierto y no se decide solo.
  // `hecho`: su número en la mente; `choca`: con cuál choca (se elige uno, o valen los dos).
  | { tipo: 'aprendido'; id: string; texto: string; nuevo: boolean; tema?: string; antes?: string; aclarar?: true; hecho?: number; choca?: { hecho: number; texto?: string } }
  | { tipo: 'olvidado'; id: string }   // el Deshacer de lo aprendido (solo el Taller)
  | { tipo: 'permiso'; titulo: string; clase?: string; concedido: boolean; ms: number }   // tu respuesta a un permiso y cuánto te esperó (solo el Taller)
  | { tipo: 'copia'; texto: string }   // lo que la persona debe saber de la copia de su carpeta (solo el Taller)
  // la tarea sigue en una conversación nueva con una nota (taller/relevo-contexto.ts): por qué y cuánto pesaba la anterior (solo el Taller)
  // `ventana`: al plan del proveedor no le quedaba sitio para el turno releyendo la conversación (taller/relevo-ventana.ts)
  | { tipo: 'relevo-contexto'; por: 'fria' | 'grande' | 'ventana'; contexto: number; texto: string }
  // el turno lo hace otro proveedor, en la misma tarea: al plan del anterior no le quedaba sitio (taller/relevo-ventana.ts; solo el Taller)
  | { tipo: 'relevo-proveedor'; de: string; a: string; texto: string }
  // lo que la consola demuestra al acabar el turno (taller/recibo.ts; solo el Taller): si su última comprobación pasó o falló
  | { tipo: 'recibo'; estado: 'verificado' | 'falla' | 'sin-pruebas' | 'texto' | 'sin-cambios'; frase: string; prueba?: string }
  // la escalera de modelos (taller/escalera.ts; solo el Taller): por qué modelo empezó la tarea, o a cuál subió y por qué
  | { tipo: 'escalera'; accion: 'empezar' | 'subir' | 'tope' | 'sin-subir'; modelo: string; texto: string }
  // la tarea se cortó (Esme se cerró, se cayó o el ordenador se apagó) y se retomó donde iba (taller.retomar; solo el Taller)
  | { tipo: 'retomada'; por: 'cierre' | 'apagado' | 'caida'; texto: string }

type Opciones = { comando: string; args: string[]; cwd: string; env?: Record<string, string>
  config?: Record<string, string>   // id de opción → valor deseado; se aplica antes de cada pregunta
  mcp?: { nombre: string; url: string; token: string; cabeceras?: Record<string, string> }
  masMcp?: McpServer[]
  alEvento: (e: EventoMotor) => void
  alPedirPermiso: (p: { titulo: string; opciones: { id: string; nombre: string; tipo: string }[]; clase?: string }) => Promise<string | 'cancelar'>
  entrarCon?: string   // método de inicio de sesión del agente (authMethods): se llama a authenticate antes de abrir la sesión
  lanzar?: typeof spawnReal
  permitidas?: string[] }   // credenciales que la tarea declara: pasan aunque parezcan credencial

export type MetodoEntrada = { id: string; nombre: string; descripcion: string; terminal: boolean }

/** Cómo se entra en un agente (su `authMethods`). Los «por terminal» los resuelve el propio agente en una consola; el resto,
 *  con `entrarCon` (algunos abren tu navegador para que inicies sesión con tu cuenta). */
/** El entorno del agente: el del usuario **sin las credenciales**, salvo las que el motor
 * necesita (las llaves de Esme) y las que la tarea declara. */
export function entornoDelAgente(o: Pick<Opciones, 'env' | 'permitidas'>): Record<string, string> {
  const propias = Object.keys(o.env ?? {})
  return enjaular({ ...process.env, ...o.env }, [...propias, ...(o.permitidas ?? [])]).env
}

export async function metodosDeEntrada(o: Pick<Opciones, 'comando' | 'args' | 'cwd' | 'env' | 'lanzar' | 'permitidas'>): Promise<MetodoEntrada[]> {
  const hijo = (o.lanzar ?? spawnReal)(o.comando, o.args, { cwd: o.cwd, env: entornoDelAgente(o), stdio: ['pipe', 'pipe', 'ignore'] })
  hijo.stdin?.on('error', () => {})
  const conn = new ClientSideConnection(() => ({ sessionUpdate: async () => {}, requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }) }),
    ndJsonStream(Writable.toWeb(hijo.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(hijo.stdout!) as ReadableStream<Uint8Array>))
  try {
    const muerto = new Promise<never>((_, rej) => { hijo.on('error', rej); hijo.on('close', () => rej(new Error('El agente se cerró sin responder.'))) })
    const tarde = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('El agente no respondió a tiempo.')), 20_000))
    const ini = await Promise.race([conn.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'esme', version: '0.1.0' } }), muerto, tarde])
    return aMetodos(ini.authMethods)
  } finally { if (hijo.exitCode === null && !hijo.killed) hijo.kill('SIGTERM') }
}

const aMetodos = (metodos: { id: string; name: string; description?: string | null }[] | undefined): MetodoEntrada[] =>
  (metodos ?? []).map((m) => {
    const meta = (m as { _meta?: { type?: string } })._meta
    return { id: m.id, nombre: m.name, descripcion: m.description ?? '', terminal: meta?.type === 'terminal' }
  })

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : String(e))

export type EstadoCuenta =
  | { estado: 'lista'; ms: number; modelo?: string }   // modelo: si hubo que cambiar a otra cuenta para que respondiera
  | { estado: 'entrar'; motivo: string; metodos: MetodoEntrada[] }
  | { estado: 'sin-cuota'; motivo: string }
  | { estado: 'no-arranca'; motivo: string }

/** La prueba de cuenta (el `probe()` que Deska hace por instancia): abre el motor, una sesión en una carpeta vacía y una
 *  pregunta mínima. Hay que preguntar: algún motor (el adaptador de Claude) abre la sesión sin cuenta y solo falla al
 *  responder. Gasta lo mínimo de su cuota (una palabra), así que se lanza a mano, no sola. Según dónde y cómo falle:
 *  lista · pide entrar (con sus métodos) · sin cuota · no arranca. */
export async function probarCuenta(o: Pick<Opciones, 'comando' | 'args' | 'cwd' | 'env' | 'lanzar' | 'permitidas'> & { entrarCon?: string }, plazoMs = 60_000): Promise<EstadoCuenta> {
  const inicio = Date.now()
  let hijo: ReturnType<typeof spawnReal>
  try { hijo = (o.lanzar ?? spawnReal)(o.comando, o.args, { cwd: o.cwd, env: entornoDelAgente(o), stdio: ['pipe', 'pipe', 'ignore'] }) }
  catch (e) { return { estado: 'no-arranca', motivo: mensajeDe(e) } }
  hijo.stdin?.on('error', () => {})
  const conn = new ClientSideConnection(() => ({ sessionUpdate: async () => {}, requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }) }),
    ndJsonStream(Writable.toWeb(hijo.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(hijo.stdout!) as ReadableStream<Uint8Array>))
  let reloj: NodeJS.Timeout | undefined
  const muerto = new Promise<never>((_, rej) => { hijo.on('error', rej); hijo.on('close', () => rej(new Error('La IA se cerró sin responder.'))) })
  const tarde = new Promise<never>((_, rej) => { reloj = setTimeout(() => rej(new Error(`La IA no respondió en ${Math.round(plazoMs / 1000)} s.`)), plazoMs) })
  muerto.catch(() => {}); tarde.catch(() => {})   // la carrera ya las atiende: que una perdedora no quede como rechazo suelto
  const carrera = <T,>(p: Promise<T>) => Promise.race([p, muerto, tarde])
  let metodos: MetodoEntrada[] = []
  try {
    const ini = await carrera(conn.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'esme', version: '0.1.0' } }))
    metodos = aMetodos(ini.authMethods)
    // como el Taller: si entraste con un método, cada sesión empieza llamándolo
    if (o.entrarCon) await carrera(conn.authenticate({ methodId: o.entrarCon }))
    const s = await carrera(conn.newSession({ cwd: o.cwd, mcpServers: [] }))
    const preguntar = () => carrera(conn.prompt({ sessionId: s.sessionId, prompt: [{ type: 'text', text: 'Responde solo con la palabra: ok' }] }))
    try { await preguntar() } catch (e) {
      // como el Taller: si lo agotado es una cuenta y el motor tiene otra (tu OpenRouter en OpenCode), se prueba con esa
      const otra = cuotaAgotada(mensajeDe(e)) ? gratisDeOtroProveedor(s.configOptions ? traducirOpciones(s.configOptions) : [], new Set()) : null
      if (!otra) throw e
      await carrera(conn.setSessionConfigOption({ sessionId: s.sessionId, configId: 'model', value: otra }))
      await preguntar()
      return { estado: 'lista', ms: Date.now() - inicio, modelo: otra }
    }
    return { estado: 'lista', ms: Date.now() - inicio }
  } catch (e) {
    const motivo = mensajeDe(e)
    if (cuotaAgotada(motivo)) return { estado: 'sin-cuota', motivo }
    if (necesitaSesion(motivo) || claveRechazada(motivo)) return { estado: 'entrar', motivo, metodos }
    return { estado: 'no-arranca', motivo }
  } finally {
    clearTimeout(reloj)
    if (hijo.exitCode === null && !hijo.killed) hijo.kill('SIGTERM')
  }
}

export function traducirOpciones(cfg: SessionConfigOption[]): OpcionConfig[] {
  return cfg.flatMap((c) => {
    if (c.type !== 'select') return []
    const items = c.options.flatMap((x) => ('group' in x ? x.options : [x]))
    return [{ id: c.id, nombre: c.name, actual: c.currentValue,
      valores: items.map((v) => ({ id: v.value, nombre: v.name, ...(v.description ? { descripcion: v.description } : {}) })) }]
  })
}

// De la entrada cruda de una herramienta solo sale lo que la describe (orden, búsqueda, URL…), nunca contenidos de ficheros.
const CLAVES_DETALLE = ['command', 'cmd', 'pattern', 'query', 'regex', 'url', 'description']
function detalleDe(entrada: unknown): string | undefined {
  if (!entrada || typeof entrada !== 'object') return undefined
  for (const k of CLAVES_DETALLE) {
    const v = (entrada as Record<string, unknown>)[k]
    if (typeof v === 'string' && v.trim()) return v.trim().replace(/\s+/g, ' ').slice(0, 160)
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(' ').slice(0, 160)
  }
  return undefined
}
const MAX_ORDEN = 1000
/** La orden entera de una herramienta que ejecuta (`command` o `cmd`), para el recibo. */
export function ordenDe(entrada: unknown): string | undefined {
  if (!entrada || typeof entrada !== 'object') return undefined
  for (const k of ['command', 'cmd']) {
    const v = (entrada as Record<string, unknown>)[k]
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, MAX_ORDEN)
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string')) return v.join(' ').slice(0, MAX_ORDEN)
  }
  return undefined
}
const relativa = (ruta: string, cwd: string) => { const r = relative(cwd, ruta); return r && !r.startsWith('..') && !isAbsolute(r) ? r : ruta }

function traducir(n: SessionNotification, cwd = ''): EventoMotor | null {
  const u = n.update
  switch (u.sessionUpdate) {
    case 'agent_message_chunk': return u.content.type === 'text' ? { tipo: 'texto', texto: u.content.text } : null
    case 'agent_thought_chunk': return u.content.type === 'text' ? { tipo: 'pensamiento', texto: u.content.text } : null
    case 'plan': return { tipo: 'plan', pasos: u.entries.map((e) => ({ texto: e.content, estado: e.status })) }
    case 'tool_call': case 'tool_call_update': {
      const diff = (u.content ?? []).flatMap((c) => c.type === 'diff' ? [{ ruta: c.path, ...(c.oldText != null ? { antes: c.oldText } : {}), despues: c.newText }] : [])
      const rutas = (u.locations ?? []).map((l) => (cwd ? relativa(l.path, cwd) : l.path))
      const detalle = detalleDe(u.rawInput)
      const orden = u.kind === 'execute' ? ordenDe(u.rawInput) : undefined
      return { tipo: 'herramienta', id: u.toolCallId, ...(u.title ? { titulo: u.title } : {}), ...(u.status ? { estado: u.status } : {}),
        ...(u.kind ? { clase: u.kind } : {}), ...('name' in u && u.name ? { nombre: u.name } : {}), ...(rutas.length ? { rutas } : {}),
        ...(detalle ? { detalle } : {}), ...(orden ? { orden } : {}), ...(diff.length ? { diff } : {}) }
    }
    case 'usage_update': return { tipo: 'contexto', usado: u.used, total: u.size, ...(u.cost ? { coste: { cantidad: u.cost.amount, moneda: u.cost.currency } } : {}) }
    case 'config_option_update': return { tipo: 'opciones', opciones: traducirOpciones(u.configOptions) }
    default: return null
  }
}

// La última palabra del motor (stderr) merece llegar al Taller: diagnósticos honestos, no muertes mudas.
const CLAVE_ULTIMA = /required|api key|enoent|no such file|access denied|permission denied|not found|fatal|missing|invalid|eacces|cannot/i
const CLAVE_TIMIDA = /auth|token|error|denied|eacces|fallo|failed/i

/** De la queja cruda del motor en stderr, la línea que de verdad explica la muerte. */
export function ultimaPalabraDe(colchon: string): string {
  const lineas = colchon.trim().split('\n').map((l) => l.trim()).filter(Boolean)
  if (!lineas.length) return ''
  let elegida = lineas[lineas.length - 1] as string
  let puntaje = 9
  for (const l of lineas) {
    // las mías del SDK en Electron llevan su ruido primero; la sustancia llega con «Authentication required…»
    const n = CLAVE_ULTIMA.test(l) && l.length > 14 ? (l.startsWith('data:') ? 3 : 0) : CLAVE_TIMIDA.test(l) && l.length > 14 ? 2 : 9
    if (n < puntaje) { puntaje = n; elegida = l }
  }
  return elegida
}

export async function abrirSesionACP(o: Opciones): Promise<{ preguntar(texto: string): Promise<string>; cancelar(): Promise<void>; cerrar(): void; configurar(id: string, valor: string): Promise<void> }> {
  console.error(`[asesor] spawn ${o.comando.slice(-52)} · args ${o.args.length} · env extra: ${Object.keys(o.env ?? {}).join(',') || 'nada'}`)
  const hijo = (o.lanzar ?? spawnReal)(o.comando, o.args, { cwd: o.cwd, env: entornoDelAgente(o), stdio: ['pipe', 'pipe', 'pipe'] })
  let causa: Error | null = null
  let avisar!: (e: Error) => void
  const muerte = new Promise<never>((_, rej) => { avisar = rej }); muerte.catch(() => {})
  const caer = (e: Error) => { if (!causa) { causa = e; avisar(e) } }
  let colchon = ''
  hijo.stderr?.on('data', (d: unknown) => { colchon = `${colchon}${String(d)}`.slice(-1800) })
  const ultima = () => { const l = ultimaPalabraDe(colchon); return l ? ` Su última palabra: «${l.slice(0, 240)}».` : '' }
  hijo.on('error', (e) => caer(new Error(`No se pudo lanzar el programa de la IA «${o.comando}»: ${e.message}`)))
  hijo.on('close', (code, sig) => caer(new Error(`La IA terminó inesperadamente (${sig ?? `código ${code}`}).${ultima()}`)))
  hijo.stdin?.on('error', () => {})
  const cerrar = () => { if (hijo.exitCode === null && !hijo.killed) hijo.kill('SIGTERM'); caer(new Error(`La sesión con la IA está cerrada.${ultima()}`)) }

  let opciones: OpcionConfig[] = []
  const deseada: Record<string, string> = { ...o.config }
  let ultimoCambio = Date.now()
  let defender: (() => void) | null = null   // existe cuando la sesión ya está abierta
  const nuevasOpciones = (e: Extract<EventoMotor, { tipo: 'opciones' }>) => {
    opciones = e.opciones; ultimoCambio = Date.now(); o.alEvento(e)
    defender?.()
  }

  const stream = ndJsonStream(Writable.toWeb(hijo.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(hijo.stdout!) as ReadableStream<Uint8Array>)
  const conn = new ClientSideConnection(() => ({
    sessionUpdate: (n) => { const e = traducir(n, o.cwd); if (e?.tipo === 'opciones') nuevasOpciones(e); else if (e) o.alEvento(e) },
    requestPermission: async (p) => {
      const r = await o.alPedirPermiso({ titulo: p.toolCall.title ?? '', opciones: p.options.map((x) => ({ id: x.optionId, nombre: x.name, tipo: x.kind })), ...(p.toolCall.kind ? { clase: p.toolCall.kind } : {}) })
      return { outcome: r === 'cancelar' ? { outcome: 'cancelled' } : { outcome: 'selected', optionId: r } }
    },
  }), stream)

  // Si la conexión cae, el SDK rechaza antes de que veamos el cierre del proceso: esperamos un instante y damos el error claro.
  const vivo = <T>(p: Promise<T>) => Promise.race([p, muerte]).catch(async (e) => {
    if (!causa) await new Promise((r) => setTimeout(r, 300))
    throw causa ?? e
  })
  try {
    const ini = await vivo(conn.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'esme', version: '0.1.0' } }))
    const http = !!ini.agentCapabilities?.mcpCapabilities?.http
    const mcpServers: McpServer[] = [
      ...(o.mcp && http ? [{ type: 'http' as const, name: o.mcp.nombre, url: o.mcp.url, headers: [{ name: 'Authorization', value: `Bearer ${o.mcp.token}` }, ...Object.entries(o.mcp.cabeceras ?? {}).map(([name, value]) => ({ name, value }))] }] : []),
      // las herramientas que conectaste en la Tienda: las locales siempre; las remotas, si el agente habla HTTP
      ...(o.masMcp ?? []).filter((x) => !('type' in x) || http),
    ]
    if (o.entrarCon) await vivo(conn.authenticate({ methodId: o.entrarCon }))
    const nueva = await vivo(conn.newSession({ cwd: o.cwd, mcpServers }))
    const { sessionId } = nueva
    if (nueva.configOptions) nuevasOpciones({ tipo: 'opciones', opciones: traducirOpciones(nueva.configOptions) })
    const poner = async (id: string, valor: string) => {
      const r = await vivo(conn.setSessionConfigOption({ sessionId, configId: id, value: valor }))
      nuevasOpciones({ tipo: 'opciones', opciones: traducirOpciones(r.configOptions) })
    }
    // Solo lo que existe, es válido y es distinto del valor actual; un fallo se avisa pero no para la tarea.
    const aplicar = async () => {
      for (const [id, valor] of Object.entries(deseadaConEsfuerzo(deseada, opciones))) {
        const op = opciones.find((x) => x.id === id)
        if (!op || op.actual === valor || !op.valores.some((v) => v.id === valor)) continue
        try { await poner(id, valor) } catch (e) { o.alEvento({ tipo: 'fallo', mensaje: `No se pudo cambiar «${op.nombre}»: ${e instanceof Error ? e.message : String(e)}` }) }
      }
    }
    // Motores como OpenCode cargan su configuración un instante después de abrir y pisan el modelo elegido.
    // Antes de la primera pregunta se espera a que las opciones dejen de cambiar (400 ms quietas, 2,5 s como mucho)…
    const abierta = Date.now()
    let asentada = false
    const asentar = async () => {
      while (!asentada && opciones.length && Date.now() - ultimoCambio < 400 && Date.now() - abierta < 2500) await new Promise((r) => setTimeout(r, 50))
      asentada = true
    }
    // …y si después el motor cambia una opción por su cuenta, se vuelve a poner la elegida (con tope, para no pelear sin fin).
    let defensas = 0
    defender = () => {
      if (causa || defensas >= 5) return
      const pisada = Object.entries(deseadaConEsfuerzo(deseada, opciones)).some(([id, v]) => { const op = opciones.find((x) => x.id === id); return op && op.actual !== v && op.valores.some((x) => x.id === v) })
      if (pisada) { defensas++; void aplicar() }
    }
    return {
      // el esfuerzo es de Esme, no del programa: se traduce a su opción de esfuerzo (si la tiene) al aplicar
      configurar: async (id, valor) => { deseada[id] = valor; if (causa) return; if (id === 'esfuerzo' || id === 'razonamiento') await aplicar(); else await poner(id, valor) },
      preguntar: async (texto) => {
        if (causa) throw causa
        await asentar()
        await aplicar()
        const r = await vivo(conn.prompt({ sessionId, prompt: [{ type: 'text', text: texto }] }))
        if (r.usage) {
          const x = r.usage
          o.alEvento({ tipo: 'uso', entrada: x.inputTokens, salida: x.outputTokens, ...(x.thoughtTokens != null ? { pensamiento: x.thoughtTokens } : {}),
            ...(x.cachedReadTokens != null ? { cacheLectura: x.cachedReadTokens } : {}), ...(x.cachedWriteTokens != null ? { cacheEscritura: x.cachedWriteTokens } : {}) })
        }
        return r.stopReason
      },
      cancelar: async () => { if (!causa) await conn.cancel({ sessionId }) },
      cerrar,
    }
  } catch (e) {
    // la causa previa (el proceso murió) manda; si no, el error que dio el propio agente, que cerrar() no debe tapar
    const previa = causa
    cerrar()
    throw previa ?? (e instanceof Error ? e : new Error(typeof (e as { message?: unknown })?.message === 'string' ? (e as { message: string }).message : JSON.stringify(e)))
  }
}

// Arrancar las herramientas conectadas (docs/superpowers/specs/2026-10-18-manos.md, paso 2): de su ficha y tus claves
// sale qué ejecutar (npx/uvx, con la versión fijada) o a qué dirección hablar. El Gestor mantiene un cliente por
// herramienta, convierte sus acciones en herramientas del modelo con el mismo guardián de permisos que las propias,
// y lo cierra todo al salir.
//
// Encima de @ai-sdk/mcp (mcp/intermediario.ts): habla 2026-07-28 y las versiones viejas con cualquier servidor, sigue
// las llamadas largas por tareas, guarda la lista según su `ttlMs` y mide cada servidor (mcp/ficha.ts): versión,
// extensiones, fichas que pesan sus esquemas, latencia, aciertos y la huella de cada herramienta.
import { createHash } from 'node:crypto'
import { createMCPClient, fingerprintMCPAppResource, readMCPAppResource, type ListToolsResult, type MCPTransport, type OAuthClientProvider } from '@ai-sdk/mcp'
import { Experimental_StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import type { ToolSet } from 'ai'
import { almacenEnMemoria, type AlmacenMedidas } from './mcp/almacen'
import { appsDe, MIME_APP, paraLaIA, politicaDeApp } from './mcp/apps'
import { entradaDe, fresca, type EntradaLista } from './mcp/cache-lista'
import {
  anotarAhorro, anotarApp, anotarConexion, anotarLista, anotarLlamada, anotarTarea, apartadasDe, aprobar, cambiosDe, claseDeFallo, medidaVacia, vistaFicha, type Medida,
} from './mcp/ficha'
import { fetchIntermediario, PLAZO_SONDEO, sondearHttp, TransporteIntermediario, type Observador } from './mcp/intermediario'
import type { AppServidor, CambiosServidor, FichaServidor, RecursoApp } from './mcp/tipos'
import { EXT_APPS, EXT_TAREAS, metaModerna, pareceModerno } from './mcp/version'
import { conGuardia, type Manos } from './propias'
import type { Ficha } from './registro-mcp'

export type Lanzamiento = { tipo: 'stdio'; comando: string; args: string[]; env: Record<string, string> } | { tipo: 'http'; url: string; headers: Record<string, string> }

const conValor = (f: Ficha, valores: Record<string, string>, donde: 'env' | 'cabecera') =>
  Object.fromEntries(f.variables.filter((v) => v.donde === donde && valores[v.nombre]).map((v) => [v.nombre, valores[v.nombre]]))

export type PythonEsme = { python: string; extraPython: string | null }
export function lanzamientoDe(f: Ficha, valores: Record<string, string>, py?: PythonEsme): Lanzamiento {
  const c = f.conexion
  if (c.tipo === 'forjada') {
    if (!py) throw new Error('Falta el Python de Esme para arrancar una herramienta forjada.')
    return { tipo: 'stdio', comando: py.python, args: [c.fichero], env: py.extraPython ? { PYTHONPATH: py.extraPython, PYTHONNOUSERSITE: '1' } : {} }
  }
  if (c.tipo === 'remoto') return { tipo: 'http', url: c.url, headers: conValor(f, valores, 'cabecera') }
  if (c.tipo === 'npm') return { tipo: 'stdio', comando: 'npx', args: ['-y', c.version ? `${c.paquete}@${c.version}` : c.paquete, ...(c.args ?? [])], env: conValor(f, valores, 'env') }
  return { tipo: 'stdio', comando: 'uvx', args: [c.version ? `${c.paquete}==${c.version}` : c.paquete, ...(c.args ?? [])], env: conValor(f, valores, 'env') }
}

export const faltan = (f: Ficha, valores: Record<string, string>) => f.variables.filter((v) => v.requerida && !valores[v.nombre]).map((v) => v.nombre)

/** figma + get.file → figma__get_file (los modelos aceptan [a-zA-Z0-9_-], como mucho 64). */
export const nombreAccion = (slug: string, accion: string) => `${slug}__${accion.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')}`.slice(0, 64)

type Cliente = Awaited<ReturnType<typeof createMCPClient>>
type Conexion = { cliente: Cliente }
export type Conectada = { ficha: Ficha; activa: boolean }
export type OpcionesGestor = {
  medidas?: AlmacenMedidas
  ahora?: () => number
  /** quien pinte las Apps lo enciende: solo entonces Esme declara que entiende interfaces (io.modelcontextprotocol/ui) */
  apps?: boolean
  plazoSondeoMs?: number
  plazoTareaMs?: number
  /** el transporte de stdio (las pruebas dan uno en memoria; si no, el de la librería) */
  transporteStdio?: (l: Extract<Lanzamiento, { tipo: 'stdio' }>) => MCPTransport
  fetch?: typeof fetch
}

const CLIENTE = { name: 'Esme', version: '1' }
const resumen = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16)

export class GestorMCP {
  private clientes = new Map<string, Promise<Conexion>>()
  private listas = new Map<string, EntradaLista<ListToolsResult>>()
  private avisado = new Map<string, string>()   // lo apartado que ya se dijo, por servidor: no se repite en cada turno
  private readonly medidas: AlmacenMedidas
  private readonly ahora: () => number
  private readonly capacidades: Record<string, unknown>

  // authDe: el inicio de sesión OAuth de cada herramienta remota (en la conversación, nunca abre el navegador)
  constructor(private readonly valoresDe: (f: Ficha) => Record<string, string>, private readonly authDe?: (f: Ficha) => OAuthClientProvider, private readonly py?: PythonEsme, private readonly o: OpcionesGestor = {}) {
    this.medidas = o.medidas ?? almacenEnMemoria()
    this.ahora = o.ahora ?? Date.now
    // Esme sabe seguir tareas; interfaces, solo si hay quien las pinte
    this.capacidades = { extensions: { [EXT_TAREAS]: {}, ...(o.apps ? { [EXT_APPS]: { mimeTypes: [MIME_APP] } } : {}) } }
  }

  private medida = (slug: string): Medida => this.medidas.leer(slug) ?? medidaVacia()
  private anotar(slug: string, f: (m: Medida) => Medida) { this.medidas.guardar(slug, f(this.medida(slug))) }

  private cliente(f: Ficha): Promise<Conexion> {
    const previo = this.clientes.get(f.slug)
    if (previo) return previo
    const p = this.abrir(f)
    p.catch(() => this.clientes.delete(f.slug))   // si no arrancó, se reintenta la próxima vez
    this.clientes.set(f.slug, p)
    return p
  }

  private async abrir(f: Ficha): Promise<Conexion> {
    const t0 = this.ahora()
    const l = lanzamientoDe(f, this.valoresDe(f), this.py)
    try {
      // por stdio, un viejo que calla ante server/discover costaría el plazo entero en cada conexión: si la última
      // vez fue viejo, directo a initialize; si eso dice que ya es moderno (o no contesta), se sondea con calma
      const directo = l.tipo === 'stdio' && this.medida(f.slug).era === 'antigua'
      let cliente: Cliente
      try { cliente = await this.intento(f, l, directo) } catch (e) {
        if (!directo || !pareceModerno(e)) throw e
        cliente = await this.intento(f, l, false)
      }
      const ir = cliente.initializeResult
      const extensiones = Object.keys((ir.capabilities as { extensions?: Record<string, unknown> }).extensions ?? {})
      this.anotar(f.slug, (m) => anotarConexion(m, { ms: this.ahora() - t0, ok: true, ahora: this.ahora(), version: ir.protocolVersion, extensiones }))
      return { cliente }
    } catch (e) {
      this.anotar(f.slug, (m) => anotarConexion(m, { ms: this.ahora() - t0, ok: false, ahora: this.ahora() }))
      throw e
    }
  }

  private async intento(f: Ficha, l: Lanzamiento, sinSondeo: boolean): Promise<Cliente> {
    const meta = metaModerna(this.capacidades, CLIENTE)
    const observador: Observador = { tarea: (fin) => this.anotar(f.slug, (m) => anotarTarea(m, fin)) }
    const plazoSondeoMs = this.o.plazoSondeoMs ?? PLAZO_SONDEO, plazoTareaMs = this.o.plazoTareaMs
    {
      let transport: MCPTransport | Parameters<typeof createMCPClient>[0]['transport'], descubrir = true
      if (l.tipo === 'http') {
        const auth = this.authDe?.(f)
        const token = (await auth?.tokens())?.access_token
        // se sondea con calma antes (la librería solo espera 1 s) y luego se le da esa misma respuesta
        const sondeo = await sondearHttp(l.url, { ...l.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) }, { meta, plazoMs: plazoSondeoMs, fetch: this.o.fetch })
        descubrir = sondeo.era !== 'antigua'
        const descubrimiento = sondeo.era === 'moderna' ? sondeo.descubrimiento : undefined
        transport = { type: 'http', url: l.url, headers: l.headers, redirect: 'follow', ...(auth ? { authProvider: auth } : {}),
          fetch: fetchIntermediario(this.o.fetch ?? fetch, { descubrimiento: () => descubrimiento, plazoTareaMs, observador }) }
      } else {
        const interior = this.o.transporteStdio?.(l) ?? new Experimental_StdioMCPTransport({ command: l.comando, args: l.args, env: { ...process.env as Record<string, string>, ...l.env } })
        transport = new TransporteIntermediario(interior, { meta, plazoSondeoMs, plazoTareaMs, observador, sinSondeo })
      }
      return await createMCPClient({
        transport, clientName: CLIENTE.name, version: CLIENTE.version, capabilities: this.capacidades as never, protocolVersionDiscovery: descubrir,
        initializationOptions: { timeout: 30_000 + (l.tipo === 'stdio' && !sinSondeo ? plazoSondeoMs : 0) }, onUncaughtError: (e) => console.error(`[mcp ${f.slug}]`, e),
      })
    }
  }

  // la autorización con la que se pidió la lista: una privada no se sirve con otro token (caching.mdx)
  private async contextoDe(f: Ficha): Promise<string> {
    const token = f.conexion.tipo === 'remoto' ? (await this.authDe?.(f).tokens())?.access_token : undefined
    return resumen([this.valoresDe(f), token ?? null])
  }

  /** La lista entera de herramientas (todas las páginas), o la guardada si sigue fresca. */
  private async lista(f: Ficha, c: Conexion): Promise<ListToolsResult> {
    const contexto = await this.contextoDe(f), guardada = this.listas.get(f.slug)
    if (fresca(guardada, this.ahora(), contexto)) { this.anotar(f.slug, anotarAhorro); return guardada!.valor }
    try {
      const paginas = [await c.cliente.listTools()]
      while (paginas.at(-1)!.nextCursor) paginas.push(await c.cliente.listTools({ params: { cursor: paginas.at(-1)!.nextCursor } }))
      const valor: ListToolsResult = { ...paginas.at(-1)!, tools: paginas.flatMap((p) => p.tools) }
      const e = entradaDe(valor, paginas as { ttlMs?: unknown; cacheScope?: unknown }[], this.ahora(), contexto)
      this.listas.set(f.slug, e)
      const tools = new Map(valor.tools.map((t) => [t.name, t]))
      this.anotar(f.slug, (m) => anotarLista(m, { tools: valor.tools, viajan: (n) => paraLaIA(tools.get(n)!), ahora: this.ahora(), ttlMs: e.ttlMs, ambito: e.ambito }))
      return valor
    } catch (e) {
      if (guardada) return guardada.valor   // si no contesta, la vieja sirve (caching.mdx lo permite)
      throw e
    }
  }

  /** Mide una llamada: lo que tarda y si acierta. Si la paraste tú, no cuenta contra el servidor. */
  private async medirLlamada(slug: string, llamar: () => Promise<unknown>, senal?: AbortSignal): Promise<unknown> {
    const t0 = this.ahora()
    try {
      const r = await llamar()
      const rechazo = !!r && typeof r === 'object' && (r as { isError?: unknown }).isError === true
      this.anotar(slug, (m) => anotarLlamada(m, { ms: this.ahora() - t0, ok: !rechazo, ...(rechazo ? { fallo: 'rechazo' as const } : {}), ahora: this.ahora() }))
      return r
    } catch (e) {
      if (!senal?.aborted) this.anotar(slug, (m) => anotarLlamada(m, { ms: this.ahora() - t0, ok: false, fallo: claseDeFallo(e), ahora: this.ahora() }))
      // «no existe» o «parámetros no válidos»: la lista guardada puede estar vieja
      const code = (e as { code?: unknown }).code
      if (code === -32601 || code === -32602) this.listas.delete(slug)
      throw e
    }
  }

  /** Las acciones de una herramienta, sin permisos (para probarla al conectarla y contar cuántas trae). */
  async acciones(f: Ficha): Promise<{ nombre: string; descripcion: string }[]> {
    const l = await this.lista(f, await this.cliente(f))
    return l.tools.map((t) => ({ nombre: t.name, descripcion: t.description ?? '' }))
  }

  /** Todas las acciones de las herramientas activas, cada una con el guardián de permisos. Lo que no arranca se cuenta,
   * y lo que cambió desde que lo aprobaste se aparta y se dice. */
  async herramientas(conectadas: Conectada[], m: Pick<Manos, 'preguntar' | 'politicas' | 'guardarPolitica' | 'conocidas' | 'alPaso'>): Promise<{ tools: ToolSet; fallos: string[] }> {
    const tools: ToolSet = {}, fallos: string[] = []
    await Promise.all(conectadas.filter((c) => c.activa).map(async ({ ficha }) => {
      try {
        const c = await this.cliente(ficha)
        const lista = await this.lista(ficha, c)
        const medida = this.medida(ficha.slug), fuera = apartadasDe(medida)
        // se dice una vez, y otra si cambia lo apartado (otra herramienta, u otra huella de la misma)
        const firma = [...fuera].sort().map((n) => `${n}:${medida.actuales?.[n]?.total ?? ''}`).join(',')
        const decir = fuera.size > 0 && this.avisado.get(ficha.slug) !== firma
        if (fuera.size) this.avisado.set(ficha.slug, firma); else this.avisado.delete(ficha.slug)
        if (decir) fallos.push(`${ficha.titulo}: ${fuera.size === 1 ? 'una acción cambió' : `${fuera.size} acciones cambiaron`} desde que la aprobaste; queda${fuera.size === 1 ? '' : 'n'} apartada${fuera.size === 1 ? '' : 's'} hasta que lo revises en Herramientas.`)
        const propias = c.cliente.toolsFromDefinitions({ ...lista, tools: lista.tools.filter((t) => paraLaIA(t) && !fuera.has(t.name)) })
        for (const [accion, t] of Object.entries(propias)) {
          const nombre = nombreAccion(ficha.slug, accion)
          const original = t as unknown as { execute?: (a: unknown, o: unknown) => PromiseLike<unknown> | unknown }
          if (!original.execute) continue
          tools[nombre] = { ...t, execute: (a: unknown, o: { toolCallId: string; abortSignal?: AbortSignal }) =>
            conGuardia(m, nombre, async (x: unknown) => await this.medirLlamada(ficha.slug, async () => await original.execute!(x, o), o?.abortSignal))(a, o) } as ToolSet[string]
        }
      } catch (e) { fallos.push(`${ficha.titulo}: ${e instanceof Error ? e.message : String(e)}`) }
    }))
    return { tools, fallos }
  }

  /** Lo medido de un servidor (null si nunca se conectó). */
  ficha(slug: string): FichaServidor | null { const m = this.medidas.leer(slug); return m ? vistaFicha(slug, m) : null }
  /** Lo que cambió desde la última aprobación. */
  cambios(slug: string): CambiosServidor | null { const m = this.medidas.leer(slug); return m ? cambiosDe(slug, m) : null }
  /** Das por buenas sus herramientas (y sus interfaces) tal como están ahora. */
  aprobar(slug: string): boolean {
    const m = this.medidas.leer(slug)
    if (!m) return false
    this.medidas.guardar(slug, aprobar(m, this.ahora()))
    return true
  }

  /** Qué herramientas traen interfaz propia (MCP Apps). */
  async apps(f: Ficha): Promise<AppServidor[]> { return appsDe((await this.lista(f, await this.cliente(f))).tools) }
  /** El HTML de una interfaz con la política con la que se tiene que pintar (y si cambió desde que la aprobaste). */
  async recursoApp(f: Ficha, uri: string): Promise<RecursoApp> {
    const c = await this.cliente(f)
    const r = await readMCPAppResource({ client: c.cliente, uri })
    const huella = await fingerprintMCPAppResource(r)
    this.anotar(f.slug, (m) => anotarApp(m, uri, huella))
    return { uri, mimeType: r.mimeType, html: r.html, politica: politicaDeApp(r.meta), huella, cambio: this.medida(f.slug).apps?.[uri] !== huella }
  }

  async olvidar(slug: string) { const c = this.clientes.get(slug); this.clientes.delete(slug); this.listas.delete(slug); await c?.then((x) => x.cliente.close()).catch(() => {}) }
  /** Al quitarla del todo, también lo medido: si vuelves a conectarla, se empieza de cero. */
  async quitar(slug: string) { await this.olvidar(slug); this.medidas.borrar(slug) }
  async cerrar() { await Promise.all([...this.clientes.keys()].map((s) => this.olvidar(s))); this.medidas.volcar() }
}

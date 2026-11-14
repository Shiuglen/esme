// El registro de capacidades: junta las fuentes (APIs con OpenAPI, programas, agentes A2A y las herramientas MCP ya
// conectadas), guarda lo que añades en `<datos>/capacidades/` (sin secretos: esos van al llavero) y pasa cada uso por el
// libro de fiabilidad. Sin Electron: el fichero, la red, los procesos y el llavero llegan inyectados (ipc.ts los pone).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { capacidadesDeAgente, descubrir, type Tarjeta } from './a2a-cliente'
import { LibroDeUsos, notaParaElegir } from './fiabilidad'
import { authDeclarada, capacidadesDeOpenApi, leerEspecificacion, operaciones, servidorDe } from './openapi'
import { pesoHerramientas } from './para-la-ia'
import { capacidadDePrograma, validarManifiesto, type Spawn } from './programas'
import type {
  AuthOpenApi, Capacidad, Fiabilidad, ListaCapacidades, ManifiestoPrograma, NuevaOpenApi, RespuestaAnadir, RespuestaProbar,
  Resultado, VistaCapacidad, VistaFuente,
} from './tipos'

export const VERSION_FUENTES = 1
const TOPE_ESPECIFICACION = 5 * 1024 * 1024

export type FuenteGuardada =
  | { id: string; tipo: 'openapi'; nombre: string; encendida: boolean; servidor: string; auth: AuthOpenApi; urlEspecificacion?: string
      etiquetas?: string[]; operaciones?: string[]; conSecreto: boolean; avisos?: string[] }
  | { id: string; tipo: 'programa'; nombre: string; encendida: boolean; manifiesto: ManifiestoPrograma }
  | { id: string; tipo: 'a2a'; nombre: string; encendida: boolean; url: string; tarjeta: Tarjeta; conSecreto: boolean }
type Estado = { v: typeof VERSION_FUENTES; fuentes: FuenteGuardada[]; apagadas: string[] }

export type Llavero = { get(k: string): string | undefined | null; set(k: string, v: string): void; remove(k: string): void }
export type DepsRegistro = {
  dir: string                                // <datos>/capacidades
  fetch: typeof fetch
  spawn: Spawn
  llavero: Llavero
  mcp?: () => Promise<Capacidad[]>           // las herramientas MCP ya conectadas, envueltas (ipc.ts)
  env?: NodeJS.ProcessEnv
  libro?: LibroDeUsos
  ahora?: () => number
}

const claveSecreto = (fuente: string) => `cap:${fuente}`
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'fuente'
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const palabras = (s: string) => sinTildes(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3)

/** Cuánto tiene que ver una capacidad con lo que se busca, de 0 a 1: las palabras de la consulta que aparecen (o
 *  empiezan igual) en su nombre, su descripción y sus etiquetas. Sin modelos ni índices: rápido y explicable. */
export function relevancia(consulta: string, c: Pick<Capacidad, 'nombre' | 'descripcion' | 'etiquetas' | 'origen'>): number {
  const q = [...new Set(palabras(consulta))]
  if (!q.length) return 1
  const texto = new Set(palabras(`${c.nombre.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')} ${c.descripcion} ${(c.etiquetas ?? []).join(' ')} ${c.origen}`))
  let n = 0
  for (const w of q) if (texto.has(w) || [...texto].some((t) => (t.length >= 4 && w.startsWith(t.slice(0, Math.max(4, t.length - 2)))) || (w.length >= 4 && t.startsWith(w.slice(0, Math.max(4, w.length - 2)))))) n++
  return n / q.length
}

/** La nota final para elegir: primero que venga a cuento, y entre las que vienen, la que funciona (fiabilidad medida). */
export const notaFinal = (rel: number, f: Fiabilidad | null) => rel * (0.4 + 0.6 * notaParaElegir(f))

export class RegistroCapacidades {
  private estado: Estado
  readonly libro: LibroDeUsos
  constructor(private readonly d: DepsRegistro) {
    this.libro = d.libro ?? new LibroDeUsos(d.dir, { ahora: d.ahora })
    this.estado = this.leer()
  }

  // ── persistencia ──────────────────────────────────────────────────────────────────────────────────────────────────
  private fichero = () => join(this.d.dir, 'fuentes.json')
  private especificacion = (id: string) => join(this.d.dir, 'especificaciones', `${id}.txt`)
  private leer(): Estado {
    try {
      const x = JSON.parse(readFileSync(this.fichero(), 'utf8')) as Estado
      if (x?.v === VERSION_FUENTES && Array.isArray(x.fuentes)) return { v: VERSION_FUENTES, fuentes: x.fuentes, apagadas: Array.isArray(x.apagadas) ? x.apagadas : [] }
    } catch { /* sin fichero o roto: se empieza vacío (y el roto se aparta al guardar) */ }
    return { v: VERSION_FUENTES, fuentes: [], apagadas: [] }
  }
  private guardar(): void {
    mkdirSync(this.d.dir, { recursive: true })
    const tmp = `${this.fichero()}.tmp`
    writeFileSync(tmp, JSON.stringify(this.estado, null, 1), { mode: 0o600 })
    renameSync(tmp, this.fichero())
  }
  private idNuevo(nombre: string): string {
    const base = slug(nombre)
    let id = base
    for (let i = 2; this.estado.fuentes.some((f) => f.id === id); i++) id = `${base.slice(0, 20)}-${i}`
    return id
  }

  // ── las capacidades, cada una pasando por el libro ─────────────────────────────────────────────────────────────────
  /** Envuelve `ejecutar` para que cada uso se apunte (solo números) y una excepción no rompa a quien llama. */
  medida(c: Capacidad): Capacidad {
    return { ...c, ejecutar: async (entrada, ctx) => {
      const t0 = Date.now()
      let r: Resultado
      try { r = await c.ejecutar(entrada ?? {}, ctx ?? {}) } catch (e) { r = { ok: false, fallo: 'otro', texto: `Falló: ${(e as Error)?.message ?? String(e)}` } }
      this.libro.apuntar({ c: c.id, ok: r.ok, fallo: r.fallo, ms: Date.now() - t0, tarea: ctx?.tarea })
      return r
    } }
  }

  private desdeFuente(f: FuenteGuardada): Capacidad[] {
    const secreto = async () => this.d.llavero.get(claveSecreto(f.id)) ?? null
    if (f.tipo === 'programa') return [capacidadDePrograma(f.manifiesto, f.id, { spawn: this.d.spawn, env: this.d.env })]
    if (f.tipo === 'a2a') return capacidadesDeAgente(f.id, f.tarjeta, { fetch: this.d.fetch, ...(f.conSecreto ? { token: secreto } : {}) })
    let texto: string
    try { texto = readFileSync(this.especificacion(f.id), 'utf8') } catch { return [] }
    const e = leerEspecificacion(texto)
    if (!e.ok) return []
    const ops = operaciones(e.doc, { etiquetas: f.etiquetas, operaciones: f.operaciones, tope: Number.MAX_SAFE_INTEGER }).ops
    return capacidadesDeOpenApi(f.id, ops, { fetch: this.d.fetch, base: new URL(f.servidor), auth: f.auth, secreto })
  }

  /** Todas, encendidas o no, ya medidas. Las de MCP vienen de su propio gestor (no se toca su cliente). */
  async todas(): Promise<{ capacidades: Capacidad[]; fallos: string[] }> {
    const fallos: string[] = [], out: Capacidad[] = []
    for (const f of this.estado.fuentes) {
      try { out.push(...this.desdeFuente(f)) } catch (e) { fallos.push(`${f.nombre}: ${(e as Error).message}`) }
    }
    if (this.d.mcp) { try { out.push(...(await this.d.mcp())) } catch (e) { fallos.push(`MCP: ${(e as Error).message}`) } }
    return { capacidades: out.map((c) => this.medida(c)), fallos }
  }

  encendida(c: Pick<Capacidad, 'id' | 'fuente' | 'origen'>): boolean {
    if (this.estado.apagadas.includes(c.id)) return false
    const f = this.estado.fuentes.find((x) => x.id === c.fuente)
    return c.origen === 'mcp' ? true : !!f?.encendida
  }

  /** Las que puede usar la IA ahora. */
  async activas(): Promise<Capacidad[]> { return (await this.todas()).capacidades.filter((c) => this.encendida(c)) }

  /** ¿Entran las dos herramientas en la mochila? Solo si añadiste algo tuyo y está encendido: las de MCP ya viajan solas. */
  hayPropiasEncendidas(): boolean {
    return this.estado.fuentes.some((f) => f.encendida)
  }

  /** Las k mejores para lo que se busca: relevancia por fiabilidad medida. */
  async buscar(consulta: string, k = 5, o: { excluir?: string } = {}): Promise<Array<{ c: Capacidad; nota: number; fiabilidad: Fiabilidad | null }>> {
    const activas = await this.activas()
    return activas.filter((c) => c.id !== o.excluir)
      .map((c) => { const fiabilidad = this.libro.de(c.id); return { c, fiabilidad, nota: notaFinal(relevancia(consulta, c), fiabilidad) } })
      .filter((x) => x.nota > 0)
      .sort((a, b) => b.nota - a.nota || a.c.id.localeCompare(b.c.id))
      .slice(0, Math.max(1, Math.min(20, k)))
  }

  // ── lo que pide la ventana ────────────────────────────────────────────────────────────────────────────────────────
  private vistaFuente(f: FuenteGuardada, n: number): VistaFuente {
    const detalle = f.tipo === 'openapi' ? f.servidor : f.tipo === 'programa' ? [f.manifiesto.orden, ...(f.manifiesto.argumentos ?? []).map((a) => (typeof a === 'string' ? a : `[${a.poner.join(' ')}]`))].join(' ') : f.tarjeta.interfaz.url
    return { id: f.id, tipo: f.tipo, nombre: f.nombre, encendida: f.encendida, detalle, capacidades: n,
      ...(f.tipo !== 'programa' ? { conSecreto: f.conSecreto } : {}), ...(f.tipo === 'openapi' && f.avisos?.length ? { avisos: f.avisos } : {}) }
  }

  async lista(): Promise<ListaCapacidades> {
    const { capacidades, fallos } = await this.todas()
    const vistas: VistaCapacidad[] = capacidades.map((c) => ({ id: c.id, origen: c.origen, fuente: c.fuente, nombre: c.nombre, descripcion: c.descripcion,
      clase: c.clase, encendida: this.encendida(c), esquema: c.esquema, fiabilidad: this.libro.de(c.id) }))
    const fuentes = this.estado.fuentes.map((f) => this.vistaFuente(f, vistas.filter((v) => v.fuente === f.id).length))
    const mcp = vistas.filter((v) => v.origen === 'mcp')
    if (mcp.length) fuentes.push({ id: 'mcp', tipo: 'mcp', nombre: 'Herramientas conectadas (MCP)', encendida: true, detalle: 'las que conectaste en Herramientas', capacidades: mcp.length })
    const activas = this.hayPropiasEncendidas()
    return { fuentes, capacidades: vistas, fallos, paraLaIA: { activas, caracteres: activas ? pesoHerramientas() : 0 } }
  }

  private async textoDeUrl(url: string): Promise<{ ok: true; texto: string } | { ok: false; error: string }> {
    let u: URL
    try { u = new URL(url) } catch { return { ok: false, error: 'La dirección no es válida.' } }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, error: 'La dirección tiene que ser http o https.' }
    try {
      const res = await this.d.fetch(u, { headers: { accept: 'application/json, application/yaml, text/yaml, */*' }, redirect: 'follow' })
      if (!res.ok) return { ok: false, error: `${u} contestó ${res.status}.` }
      const texto = await res.text()
      if (texto.length > TOPE_ESPECIFICACION) return { ok: false, error: 'La especificación pasa de 5 MB.' }
      return { ok: true, texto }
    } catch (e) { return { ok: false, error: `No se pudo traer: ${(e as Error).message}` } }
  }

  async anadirOpenApi(o: NuevaOpenApi): Promise<RespuestaAnadir> {
    if (!o?.texto && !o?.url) return { ok: false, error: 'Falta la especificación: una dirección o el texto.' }
    const crudo = o.texto ? { ok: true as const, texto: o.texto } : await this.textoDeUrl(o.url!)
    if (!crudo.ok) return crudo
    const e = leerEspecificacion(crudo.texto)
    if (!e.ok) return e
    const r = operaciones(e.doc, { etiquetas: o.etiquetas, operaciones: o.operaciones })
    if (r.demasiadas) return { ok: false, error: `La API tiene ${r.total} operaciones: elige las etiquetas (o las operaciones) que quieres, para no llenar a la IA de herramientas.`, etiquetas: r.etiquetas, total: r.total }
    if (!r.ops.length) return { ok: false, error: 'No queda ninguna operación con ese filtro.', etiquetas: r.etiquetas, total: r.total }
    const s = servidorDe(e.doc, { servidor: o.servidor, urlEspecificacion: o.url })
    if (!s.ok) return s
    const auth: AuthOpenApi = o.auth ? (({ secreto: _s, ...a }) => a)(o.auth) as AuthOpenApi : authDeclarada(e.doc)
    const titulo = (e.doc.info as { title?: unknown } | undefined)?.title
    const nombre = (o.nombre || (typeof titulo === 'string' ? titulo : '') || s.base.hostname).slice(0, 80)
    const id = this.idNuevo(nombre)
    mkdirSync(join(this.d.dir, 'especificaciones'), { recursive: true })
    writeFileSync(this.especificacion(id), crudo.texto, { mode: 0o600 })
    if (o.auth?.secreto) this.d.llavero.set(claveSecreto(id), o.auth.secreto)
    const f: FuenteGuardada = { id, tipo: 'openapi', nombre, encendida: true, servidor: s.base.toString(), auth, conSecreto: !!o.auth?.secreto || auth.tipo !== 'ninguna',
      ...(o.url ? { urlEspecificacion: o.url } : {}), ...(o.etiquetas?.length ? { etiquetas: o.etiquetas } : {}), ...(o.operaciones?.length ? { operaciones: o.operaciones } : {}),
      ...(r.avisos.length ? { avisos: r.avisos } : {}) }
    this.estado.fuentes.push(f)
    this.guardar()
    const avisos = [...r.avisos, ...(auth.tipo !== 'ninguna' && !o.auth?.secreto ? ['La API pide una clave y aún no la has dado.'] : [])]
    return { ok: true, fuente: this.vistaFuente(f, r.ops.length), capacidades: r.ops.length, ...(r.total > r.ops.length ? { omitidas: r.total - r.ops.length } : {}), ...(avisos.length ? { avisos } : {}) }
  }

  async anadirPrograma(m: ManifiestoPrograma): Promise<RespuestaAnadir> {
    const error = validarManifiesto(m)
    if (error) return { ok: false, error }
    // se guarda lo que se valida, campo a campo: nada de más del objeto que llegó
    const limpio: ManifiestoPrograma = { nombre: m.nombre, descripcion: m.descripcion, orden: m.orden, ...(m.argumentos ? { argumentos: m.argumentos } : {}),
      ...(m.parametros ? { parametros: m.parametros } : {}), ...(m.carpeta ? { carpeta: m.carpeta } : {}), ...(m.tiempoMs ? { tiempoMs: m.tiempoMs } : {}), ...(m.entorno ? { entorno: m.entorno } : {}) }
    const f: FuenteGuardada = { id: this.idNuevo(m.nombre), tipo: 'programa', nombre: m.nombre, encendida: true, manifiesto: limpio }
    this.estado.fuentes.push(f)
    this.guardar()
    return { ok: true, fuente: this.vistaFuente(f, 1), capacidades: 1 }
  }

  async anadirAgente(url: string, o: { nombre?: string; token?: string } = {}): Promise<RespuestaAnadir> {
    const r = await descubrir(url, this.d.fetch)
    if (!r.ok) return r
    const id = this.idNuevo(o.nombre || r.tarjeta.nombre)
    if (o.token) this.d.llavero.set(claveSecreto(id), o.token)
    const f: FuenteGuardada = { id, tipo: 'a2a', nombre: (o.nombre || r.tarjeta.nombre).slice(0, 80), encendida: true, url, tarjeta: r.tarjeta, conSecreto: !!o.token }
    this.estado.fuentes.push(f)
    this.guardar()
    const n = Math.max(1, r.tarjeta.habilidades.length)
    return { ok: true, fuente: this.vistaFuente(f, n), capacidades: n }
  }

  /** Enciende o apaga una fuente entera (por su id) o una capacidad suelta (por el suyo). */
  encender(id: string, si: boolean): { ok: boolean; error?: string } {
    const f = this.estado.fuentes.find((x) => x.id === id)
    if (f) f.encendida = si
    else if (/^(openapi|programa|a2a|mcp):/.test(id)) {
      this.estado.apagadas = this.estado.apagadas.filter((x) => x !== id)
      if (!si) this.estado.apagadas.push(id)
    } else return { ok: false, error: 'No existe.' }
    this.guardar()
    return { ok: true }
  }

  quitar(id: string): { ok: boolean; error?: string } {
    const f = this.estado.fuentes.find((x) => x.id === id)
    if (!f) return { ok: false, error: id === 'mcp' || id.startsWith('mcp:') ? 'Las herramientas MCP se quitan en Herramientas.' : 'No existe.' }
    this.estado.fuentes = this.estado.fuentes.filter((x) => x !== f)
    this.estado.apagadas = this.estado.apagadas.filter((x) => !x.startsWith(`${f.tipo}:${f.id}:`))
    try { this.d.llavero.remove(claveSecreto(f.id)) } catch { /* no había */ }
    if (existsSync(this.especificacion(f.id))) rmSync(this.especificacion(f.id), { force: true })
    this.guardar()
    return { ok: true }
  }

  /** Usarla desde la ventana (el botón «Probar»): es un uso de verdad y cuenta como tal. */
  async probar(id: string, entrada: Record<string, unknown> = {}): Promise<RespuestaProbar> {
    const c = (await this.todas()).capacidades.find((x) => x.id === id)
    if (!c) return { ok: false, error: 'No existe esa capacidad.' }
    const t0 = Date.now()
    const resultado = await c.ejecutar(entrada, {})
    return { ok: true, resultado, ms: Date.now() - t0 }
  }

  fiabilidad(id?: string): Fiabilidad[] { return this.libro.fiabilidad(id) }
}

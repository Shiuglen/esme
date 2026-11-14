// El enchufe universal, con estado: lo que conectaste (tus datos en un fichero, tus claves en el llavero), lo que hay
// encendido en este ordenador y el catálogo. Sin Electron: todo llega inyectado (instancia.ts lo monta en la app).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LanguageModel } from 'ai'
import type { ProveedorCatalogo } from '../catalogo/modelsdev'
import type { ProviderInfo } from '../providers'
import { limpiarClave, probarClave, problemaDeForma, type EstadoGuardado, type PruebaClave } from '../claves-proveedor'
import { automaticaPorDefecto, catalogoConAlias, conexionesDe, faltaDe, idDePropia, llaveDe, proveedorSintetico, PREFIJO_PROPIA,
  type Conexion, type Detectada, type ModeloVisto, type Propia } from './conexiones'
import { esLocal, rellenar, type Dialecto } from './dialectos'
import { buscarLocales, detectarDialecto, normalizar, type Deteccion } from './detectar'
import { fabricarModelo, listarModelosDe, probarClaveDe, type Resuelta } from './fabricar'

export type LlaveroEnchufe = { get(id: string): string | undefined; set(id: string, v: string): void; remove(id: string): void; guardadas(): string[] }
export type EstadosEnchufe = { leer(): Record<string, EstadoGuardado>; anotar(id: string, e: EstadoGuardado['estado'] | null): void }

type Guardado = { version: 1; propias: Propia[]; campos: Record<string, Record<string, string>>; automatica: Record<string, boolean>; modelos: Record<string, ModeloVisto[]> }
const VACIO = (): Guardado => ({ version: 1, propias: [], campos: {}, automatica: {}, modelos: {} })

/** Una conexión tal como la ve la ventana: lo que es, lo que le falta y cómo está. Nunca la clave. */
export type VistaConexion = Conexion & {
  /** Se puede usar ya. */
  conectada: boolean
  /** Esme la puede elegir sola (si no, solo cuando la eliges tú). */
  automatica: boolean
  claveGuardada: boolean
  estadoClave: 'comprobada' | 'sin-comprobar' | 'rechazada' | 'ilegible' | null
  claveCuando?: string
  /** «clave», «encendido» o el nombre de cada dato que falta. */
  faltan: string[]
  tusCampos: Record<string, string>
  viva: boolean
}

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; error: string }
const DIALECTOS: readonly Dialecto[] = ['openai-compatible', 'openai', 'anthropic', 'google', 'ollama']
const RECIENTE_MS = 15_000

export class Enchufe {
  private catalogo: ProveedorCatalogo[] = []
  private detectadas: Detectada[] = []
  private buscadoEn = -Infinity
  private buscando: Promise<Detectada[]> | null = null
  // lo leído y lo calculado, en memoria: la lista se pide muchas veces (una por proveedor al elegir modelos) y solo
  // cambia cuando llega el catálogo, se escribe el fichero o se encuentra algo encendido
  private g: Guardado | null = null
  private lista: { todas: Conexion[]; porId: Map<string, Conexion> } | null = null
  private ampliado: ProveedorCatalogo[] | null = null
  private invalidar() { this.lista = null; this.ampliado = null }

  constructor(private d: {
    fichero: string
    fijas: readonly ProviderInfo[]
    llavero: LlaveroEnchufe
    estados: EstadosEnchufe
    f?: typeof fetch
    ollamaHost?: string
    ahora?: () => number
    /** Cómo se hacía siempre el modelo de una fija: se respeta tal cual. */
    fabricarFija?: (id: string, modelo: string) => LanguageModel
  }) {}

  private get f() { return this.d.f ?? fetch }
  private ahora() { return (this.d.ahora ?? Date.now)() }

  ponerCatalogo(ps: readonly ProveedorCatalogo[]) { this.catalogo = [...ps]; this.invalidar() }

  // ── Lo guardado ──

  /** Una copia de lo guardado: quien la cambia la escribe con escribir(). */
  private leer(): Guardado { return structuredClone(this.g ??= this.leerDisco()) }
  private leerDisco(): Guardado {
    if (!existsSync(this.d.fichero)) return VACIO()
    try {
      const g = JSON.parse(readFileSync(this.d.fichero, 'utf8')) as Partial<Guardado>
      if (!g || typeof g !== 'object' || Array.isArray(g)) throw new Error('no es un objeto')
      return {
        version: 1,
        propias: Array.isArray(g.propias) ? g.propias.filter((p) => p && typeof p.id === 'string' && p.id.startsWith(PREFIJO_PROPIA) && DIALECTOS.includes(p.dialecto) && typeof p.baseURL === 'string') : [],
        campos: g.campos && typeof g.campos === 'object' ? g.campos : {},
        automatica: g.automatica && typeof g.automatica === 'object' ? g.automatica : {},
        modelos: g.modelos && typeof g.modelos === 'object' ? g.modelos : {},
      }
    } catch {
      // un fichero roto se aparta (para no perder nada) y se sigue sin él, como el llavero
      try { renameSync(this.d.fichero, `${this.d.fichero}.roto-${new Date(this.ahora()).toISOString().replace(/[:.]/g, '-')}`) } catch { /* nada */ }
      return VACIO()
    }
  }
  private escribir(g: Guardado) {
    mkdirSync(dirname(this.d.fichero), { recursive: true })
    writeFileSync(this.d.fichero, JSON.stringify(g, null, 2), { mode: 0o600 })
    this.g = g; this.invalidar()
  }

  // ── La lista ──

  private calcular() {
    if (!this.lista) {
      const todas = conexionesDe({ fijas: this.d.fijas, catalogo: this.catalogo, propias: (this.g ??= this.leerDisco()).propias, detectadas: this.detectadas })
      this.lista = { todas, porId: new Map(todas.map((c) => [c.id, c])) }
    }
    return this.lista
  }
  conexiones(): Conexion[] { return this.calcular().todas }
  buscar(id: string): Conexion | undefined { return this.calcular().porId.get(id) }

  private claveDe(c: Conexion): string | undefined {
    if (c.clave === 'no') return undefined
    try { return this.d.llavero.get(llaveDe(c)) || undefined } catch { return undefined }
  }
  private viva(id: string) { return this.detectadas.some((x) => x.id === id) }

  private guardadas(): Set<string> { try { return new Set(this.d.llavero.guardadas()) } catch { return new Set() } }

  private verUna(c: Conexion, guardadas: Set<string>, estados: Record<string, EstadoGuardado>): VistaConexion {
    const g = (this.g ??= this.leerDisco())
    const guardada = c.clave !== 'no' && guardadas.has(llaveDe(c))
    const clave = guardada ? this.claveDe(c) : undefined
    const falta = faltaDe(c, { clave: () => clave, campos: (id) => g.campos[id] ?? {}, viva: (id) => this.viva(id) })
    const e = estados[c.id]
    const estadoClave = !guardada ? null : !clave ? 'ilegible' as const : e?.estado === 'valida' ? 'comprobada' as const : e?.estado === 'rechazada' ? 'rechazada' as const : 'sin-comprobar' as const
    const conectada = !!falta && falta.length === 0
    return { ...c, conectada, automatica: conectada && (g.automatica[c.id] ?? automaticaPorDefecto(c)), claveGuardada: guardada, estadoClave,
      ...(clave && e?.cuando ? { claveCuando: e.cuando } : {}), faltan: falta ?? [], tusCampos: { ...(g.campos[c.id] ?? {}) }, viva: this.viva(c.id) }
  }

  vista(): VistaConexion[] {
    const guardadas = this.guardadas(), estados = this.d.estados.leer()
    return this.conexiones().map((c) => this.verUna(c, guardadas, estados))
  }
  /** Una sola, sin leer las demás. */
  ver(id: string): VistaConexion | undefined {
    const c = this.buscar(id)
    return c ? this.verUna(c, this.guardadas(), this.d.estados.leer()) : undefined
  }

  /** Lo que hace falta para hablarle: su idioma, su dirección ya rellena y su clave. */
  resolver(id: string): Resultado<{ conexion: Resuelta }> {
    const veto = this.vetado(id)
    if (veto) return { ok: false, error: veto }
    const c = this.buscar(id)
    if (!c) return { ok: false, error: `No conozco «${id}».` }
    if (!c.dialecto) return { ok: false, error: `${c.nombre}: ${c.motivo ?? 'aún no se puede usar.'}` }
    const apiKey = this.claveDe(c)
    if (c.clave === 'necesaria' && !apiKey) return { ok: false, error: `Falta la clave de ${c.nombre}: pégala en Ajustes, en Tus conexiones.` }
    const baseURL = rellenar(c.baseURL, this.leer().campos[c.id] ?? {})
    if (!baseURL) return { ok: false, error: `A ${c.nombre} le faltan datos de su dirección (${c.campos.map((x) => x.etiqueta).join(', ')}).` }
    return { ok: true, conexion: { id: c.id, nombre: c.nombre, dialecto: c.dialecto, baseURL, ...(apiKey ? { apiKey } : {}) } }
  }

  // La regla de tu organización (empresa/gancho.ts) sobre quién recibe tu trabajo: el único sitio por el que pasa
  // todo modelo que Esme hace (la conversación, el motor propio, investigar, medios, revisión, proyectos…).
  private guardia: ((s: { proveedor: string; nombre?: string; modelo?: string; local: boolean }, o?: { silencio?: boolean }) => string | null) | null = null
  ponerGuardia(g: typeof this.guardia) { this.guardia = g }
  /** La frase si tu organización no deja mandar trabajo a esta conexión (o a este modelo suyo); null si sí. */
  vetado(id: string, modelo?: string, o?: { silencio?: boolean }): string | null {
    if (!this.guardia) return null
    const c = this.buscar(id)
    return this.guardia({ proveedor: id, ...(c ? { nombre: c.nombre } : {}), ...(modelo ? { modelo } : {}), local: !!c?.local }, o)
  }

  /** El modelo de AI SDK de una conexión. Lanza con una frase si le falta algo. */
  hacerModelo(id: string, modelo: string): LanguageModel {
    const veto = this.vetado(id, modelo)
    if (veto) throw new Error(veto)
    const c = this.buscar(id)
    if (c?.origen === 'fija' && this.d.fabricarFija) return this.d.fabricarFija(id, modelo)
    const r = this.resolver(id)
    if (!r.ok) throw new Error(r.error)
    return fabricarModelo(r.conexion, modelo, this.d.f)
  }

  /** Se puede usar ya (al elegirla tú). */
  usable(id: string): boolean { return !!this.ver(id)?.conectada }
  /** Esme la puede elegir sola. */
  automatica(id: string): boolean { return !!this.ver(id)?.automatica }
  /** Si a esta conexión se le puede pegar una clave desde la ventana. */
  aceptaClave(id: unknown): id is string {
    if (typeof id !== 'string') return false
    const c = this.buscar(id)
    return !!c && !!c.dialecto && c.clave !== 'no'
  }

  // ── Conectar y desconectar ──

  async conectar(o: { id: unknown; clave?: unknown; campos?: unknown }): Promise<Resultado<{ estado?: 'valida' | 'sin-comprobar'; detalle: string }>> {
    if (typeof o.id !== 'string') return { ok: false, error: 'No sé a qué conectar.' }
    const c = this.buscar(o.id)
    if (!c) return { ok: false, error: `No conozco «${o.id}».` }
    if (!c.dialecto) return { ok: false, error: `${c.nombre}: ${c.motivo ?? 'aún no se puede usar.'}` }
    const g = this.leer()
    // los datos de la dirección: se comprueban rellenándola
    if (o.campos !== undefined) {
      if (!o.campos || typeof o.campos !== 'object' || Array.isArray(o.campos)) return { ok: false, error: 'Esos datos no se entienden.' }
      const puestos: Record<string, string> = {}
      for (const v of c.campos) { const x = (o.campos as Record<string, unknown>)[v.variable]; if (typeof x === 'string' && x.trim()) puestos[v.variable] = x.trim() }
      if (c.campos.length && !rellenar(c.baseURL, puestos)) return { ok: false, error: `Faltan datos o alguno tiene espacios o comillas: ${c.campos.map((x) => x.etiqueta).join(', ')}.` }
      g.campos[c.id] = puestos
    }
    let prueba: PruebaClave | null = null
    if (o.clave !== undefined) {
      if (c.clave === 'no') return { ok: false, error: `${c.nombre} no lleva clave.` }
      if (typeof o.clave !== 'string' || o.clave.length > 8192) return { ok: false, error: 'Eso no parece una clave.' }
      const clave = limpiarClave(o.clave)
      const forma = problemaDeForma(c.id, clave, { deOtro: c.origen === 'fija' || c.origen === 'catalogo' })
      if (forma) return { ok: false, error: forma }
      const baseURL = rellenar(c.baseURL, g.campos[c.id] ?? {})
      prueba = c.origen === 'fija' && c.id !== 'ollama' && c.id !== 'llamacpp'
        ? await probarClave(c.id as never, clave, this.f)
        : baseURL ? await probarClaveDe({ nombre: c.nombre, dialecto: c.dialecto, baseURL }, clave, this.f)
        : { estado: 'sin-comprobar', detalle: `Faltan los datos de la dirección de ${c.nombre}: la guardo sin comprobar.` }
      if (prueba.estado === 'rechazada') return { ok: false, error: prueba.detalle }
      try { this.d.llavero.set(llaveDe(c), clave) } catch (e) {
        return { ok: false, error: `No pude guardar la clave en el llavero del sistema: ${e instanceof Error ? e.message : String(e)}` }
      }
      this.d.estados.anotar(c.id, prueba.estado)
    }
    this.escribir(g)
    return prueba
      ? { ok: true, estado: prueba.estado as 'valida' | 'sin-comprobar', detalle: prueba.detalle }
      : { ok: true, detalle: `${c.nombre}: guardado.` }
  }

  /** Vuelve a preguntar al servidor si acepta la clave guardada. */
  async probar(id: unknown): Promise<Resultado<PruebaClave>> {
    if (!this.aceptaClave(id)) return { ok: false, error: 'Esa conexión no lleva clave.' }
    const c = this.buscar(id)!
    const clave = this.claveDe(c)
    if (!clave) return { ok: false, error: 'La clave guardada no se puede leer (se cifró en otro ordenador o escritorio): pégala otra vez.' }
    const r = this.resolver(id)
    const p = c.origen === 'fija' ? await probarClave(c.id as never, clave, this.f)
      : r.ok ? await probarClaveDe(r.conexion, clave, this.f) : { estado: 'sin-comprobar' as const, detalle: r.error }
    this.d.estados.anotar(c.id, p.estado)
    return { ok: true, ...p }
  }

  desconectar(id: unknown): Resultado {
    if (typeof id !== 'string') return { ok: false, error: 'No sé qué desconectar.' }
    const c = this.buscar(id)
    if (!c) return { ok: false, error: `No conozco «${id}».` }
    if (c.clave !== 'no') { try { this.d.llavero.remove(llaveDe(c)) } catch { /* ya no estaba */ } this.d.estados.anotar(c.id, null) }
    const g = this.leer(); delete g.campos[c.id]; delete g.automatica[c.id]; this.escribir(g)
    return { ok: true }
  }

  fijarAutomatica(id: unknown, si: unknown): Resultado {
    if (typeof id !== 'string' || typeof si !== 'boolean' || !this.buscar(id)) return { ok: false, error: 'No sé qué cambiar.' }
    const g = this.leer(); g.automatica[id] = si; this.escribir(g)
    return { ok: true }
  }

  // ── Tus direcciones ──

  async detectar(url: unknown, clave?: unknown): Promise<Deteccion> {
    if (typeof url !== 'string' || url.length > 2048) return { ok: false, motivo: 'url-mala', detalle: 'Esa dirección no vale.' }
    return detectarDialecto(url, { f: this.f, ...(typeof clave === 'string' && clave.trim() ? { clave: limpiarClave(clave) } : {}) })
  }

  /** Añade una dirección tuya: averigua su idioma (o usa el que digas), guarda la clave en el llavero y sus modelos. */
  async anadir(o: { url?: unknown; nombre?: unknown; clave?: unknown; dialecto?: unknown }): Promise<Resultado<{ conexion: VistaConexion; deteccion?: Deteccion }>> {
    if (typeof o.url !== 'string' || o.url.length > 2048) return { ok: false, error: 'Falta la dirección.' }
    const clave = typeof o.clave === 'string' && o.clave.trim() ? limpiarClave(o.clave) : undefined
    if (clave) { const forma = problemaDeForma('', clave, { deOtro: false }); if (forma) return { ok: false, error: forma } }
    let dialecto: Dialecto, baseURL: string, modelos: ModeloVisto[] = [], servidor: Propia['servidor'], deteccion: Deteccion | undefined
    if (typeof o.dialecto === 'string' && DIALECTOS.includes(o.dialecto as Dialecto)) {
      const n = normalizar(o.url)
      if (!n) return { ok: false, error: 'Esa dirección no vale: tiene que empezar por http:// o https://.' }
      dialecto = o.dialecto as Dialecto; baseURL = n.origen + n.ruta
    } else {
      deteccion = await detectarDialecto(o.url, { f: this.f, ...(clave ? { clave } : {}) })
      if (!deteccion.ok) return { ok: false, error: deteccion.detalle }
      ;({ dialecto, baseURL, modelos } = deteccion)
      servidor = deteccion.servidor
    }
    const g = this.leer()
    const host = new URL(baseURL).host
    const nombre = typeof o.nombre === 'string' && o.nombre.trim() ? o.nombre.trim().slice(0, 60) : host
    const id = idDePropia(nombre, new Set(this.conexiones().map((c) => c.id)))
    const propia: Propia = { id, nombre, dialecto, baseURL, local: esLocal(baseURL), conClave: !!clave, ...(servidor ? { servidor } : {}), creada: new Date(this.ahora()).toISOString() }
    if (clave) {
      try { this.d.llavero.set(id, clave) } catch (e) { return { ok: false, error: `No pude guardar la clave en el llavero del sistema: ${e instanceof Error ? e.message : String(e)}` } }
      this.d.estados.anotar(id, deteccion?.ok && deteccion.clave === 'aceptada' ? 'valida' : 'sin-comprobar')
    }
    g.propias.push(propia)
    if (modelos.length) g.modelos[id] = modelos
    this.escribir(g)
    return { ok: true, conexion: this.ver(id)!, ...(deteccion ? { deteccion } : {}) }
  }

  quitar(id: unknown): Resultado {
    if (typeof id !== 'string' || !id.startsWith(PREFIJO_PROPIA)) return { ok: false, error: 'Solo se quitan las direcciones que añadiste tú.' }
    const g = this.leer()
    if (!g.propias.some((p) => p.id === id)) return { ok: false, error: `No conozco «${id}».` }
    g.propias = g.propias.filter((p) => p.id !== id)
    delete g.campos[id]; delete g.automatica[id]; delete g.modelos[id]
    this.escribir(g)
    try { this.d.llavero.remove(id) } catch { /* no tenía */ }
    this.d.estados.anotar(id, null)
    return { ok: true }
  }

  // ── Lo que hay encendido en este ordenador ──

  /** Busca los servidores locales (con una búsqueda reciente, la reutiliza; dos a la vez comparten la misma). */
  async locales(o: { refrescar?: boolean } = {}): Promise<Detectada[]> {
    if (!o.refrescar && this.ahora() - this.buscadoEn < RECIENTE_MS) return this.detectadas
    this.buscando ??= buscarLocales({ f: this.f, ...(this.d.ollamaHost ? { ollamaHost: this.d.ollamaHost } : {}) })
      .then((ds) => { this.detectadas = ds; this.buscadoEn = this.ahora(); this.invalidar(); return ds })
      .finally(() => { this.buscando = null })
    return this.buscando
  }

  // ── Los modelos ──

  /** El catálogo con los nombres de la app, más tus direcciones y lo encendido en este ordenador (con sus modelos):
   *  lo que leen el elegir de la conversación, el trabajo de Esme y los precios. */
  catalogoAmpliado(): ProveedorCatalogo[] {
    // se pide una vez por cada consumo al calcular precios: se guarda hasta que algo cambie
    return (this.ampliado ??= this.ampliar())
  }
  private ampliar(): ProveedorCatalogo[] {
    const base = catalogoConAlias(this.catalogo)
    const ids = new Set(base.map((p) => p.id))
    const g = this.leer()
    const extra: ProveedorCatalogo[] = []
    for (const p of g.propias) if (g.modelos[p.id]?.length) extra.push(proveedorSintetico(p, g.modelos[p.id]))
    for (const d of this.detectadas) {
      const sint = proveedorSintetico({ id: d.id, nombre: d.nombre, local: true }, d.modelos)
      // lo que sirve de verdad tu servidor manda sobre la lista del catálogo (LM Studio está en los dos)
      if (ids.has(d.id)) { const i = base.findIndex((p) => p.id === d.id); base[i] = { ...base[i], modelos: sint.modelos } } else extra.push(sint)
    }
    return [...base, ...extra]
  }

  /** Los modelos de una conexión: los del catálogo si los tiene; si no, los que sirve ahora (y se recuerdan). */
  async listarModelos(id: string): Promise<string[]> {
    const deCat = this.catalogoAmpliado().find((p) => p.id === id)?.modelos ?? []
    const c = this.buscar(id)
    if (deCat.length && c?.origen !== 'propia') return deCat.map((m) => m.id)
    const r = this.resolver(id)
    if (!r.ok) throw new Error(r.error)
    const vivos = await listarModelosDe(r.conexion, this.f)
    if (c?.origen === 'propia') { const g = this.leer(); g.modelos[id] = vivos.map((m) => ({ id: m, ...(g.modelos[id]?.find((x) => x.id === m)?.contexto ? { contexto: g.modelos[id].find((x) => x.id === m)!.contexto } : {}) })); this.escribir(g) }
    return vivos
  }
}

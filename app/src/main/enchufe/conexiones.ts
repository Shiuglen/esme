// El enchufe universal: todas las conexiones que Esme sabe usar, en una sola lista. Puro.
//
// Cuatro orígenes: las fijas de siempre (providers.ts), todo el catálogo de models.dev, las direcciones que añades tú
// (la pasarela de tu empresa, tu vLLM en otra máquina) y los servidores que Esme encuentra solos en este ordenador.
// Cada una dice en qué idioma se le habla, dónde está, qué le hace falta (una clave, el id de tu cuenta…) y de dónde
// sale. Lo que no se puede usar todavía sigue en la lista, con su motivo: así nadie busca un proveedor que «no está».
import type { ModeloCatalogo, ProveedorCatalogo } from '../catalogo/modelsdev'
import type { ProviderInfo } from '../providers'
import { dialectoDeCatalogo, esLocal, etiquetaDeVariable, quitarBarra, variableDeClave, variablesDe, type Dialecto } from './dialectos'

export type Origen = 'fija' | 'catalogo' | 'propia' | 'local'
export type Servidor = 'ollama' | 'lmstudio' | 'llama.cpp' | 'vllm' | 'litellm' | 'jan' | 'koboldcpp' | 'text-generation-webui' | 'sglang' | 'docker-model-runner' | 'gpt4all' | 'otro'
export type ModeloVisto = { id: string; contexto?: number }

export type Conexion = {
  id: string
  nombre: string
  origen: Origen
  /** null: aún no se puede usar, y `motivo` dice por qué. */
  dialecto: Dialecto | null
  motivo?: string
  /** Puede llevar ${VARIABLE}: se rellena con `campos`. */
  baseURL: string
  local: boolean
  clave: 'necesaria' | 'opcional' | 'no'
  variableClave?: string
  /** Los datos de la dirección que hay que pedir (no son secretos). */
  campos: { variable: string; etiqueta: string }[]
  /** Dónde se saca la clave o se ven sus modelos. */
  donde?: string
  retiene: boolean | 'depends'
  modelos: number
  gratis: number
  servidor?: Servidor
  modeloPorDefecto?: string
}

/** Una dirección que añadiste tú. */
export type Propia = { id: string; nombre: string; dialecto: Dialecto; baseURL: string; local: boolean; conClave: boolean; servidor?: Servidor; creada: string }
/** Un servidor encontrado en este ordenador, con lo que sirve ahora mismo. */
export type Detectada = { id: string; nombre: string; servidor: Servidor; dialecto: Dialecto; baseURL: string; modelos: ModeloVisto[] }

/** Lo que models.dev llama de otra forma y la app ya tenía con su nombre (y su clave guardada con él). */
export const ALIAS: Readonly<Record<string, string>> = { opencode: 'opencode-zen', togetherai: 'together', 'fireworks-ai': 'fireworks' }
/** Nombres que ya significan otra cosa en la app o en el llavero. */
const RESERVADOS = new Set(['auto', 'esme', 'brave', 'mente', 'equipo', 'cuenta'])
const ID_VALIDO = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const PREFIJO_PROPIA = 'propia:'

const DIALECTO_FIJO: Partial<Record<string, Dialecto>> = { anthropic: 'anthropic', openai: 'openai', google: 'google', ollama: 'ollama' }

/** El catálogo con los nombres de la app: lo que models.dev llama «opencode» es nuestra «opencode-zen». */
export function catalogoConAlias(ps: readonly ProveedorCatalogo[]): ProveedorCatalogo[] {
  return ps.map((p) => {
    const id = ALIAS[p.id]
    return id ? { ...p, id, modelos: p.modelos.map((m) => ({ ...m, proveedor: id })) } : p
  })
}

/** El nombre de la llave en el llavero. Las del catálogo y las locales llevan prefijo: ningún id de fuera pisa una llave
 *  interna (la de la memoria, la de tu cuenta…). Las fijas siguen con el suyo: sus claves ya guardadas siguen valiendo. */
export function llaveDe(c: Pick<Conexion, 'id' | 'origen'>): string {
  return c.origen === 'catalogo' ? `md:${c.id}` : c.origen === 'local' ? `local:${c.id}` : c.id
}

export function conexionesDe(o: { fijas: readonly ProviderInfo[]; catalogo: readonly ProveedorCatalogo[]; propias?: readonly Propia[]; detectadas?: readonly Detectada[] }): Conexion[] {
  const cat = catalogoConAlias(o.catalogo)
  const deCat = new Map(cat.map((p) => [p.id, p]))
  const cuenta = (id: string) => { const ms = deCat.get(id)?.modelos ?? []; return { modelos: ms.length, gratis: ms.filter((m) => m.gratis).length } }
  const porId = new Map<string, Conexion>()

  for (const f of o.fijas) {
    porId.set(f.id, {
      id: f.id, nombre: f.label, origen: 'fija', dialecto: DIALECTO_FIJO[f.id] ?? 'openai-compatible',
      baseURL: quitarBarra(f.baseURL ?? ''), local: f.local, clave: f.needsKey ? 'necesaria' : 'no', campos: [],
      donde: f.claveEn ?? deCat.get(f.id)?.doc, retiene: f.retainsData, ...cuenta(f.id),
      ...(f.defaultModel ? { modeloPorDefecto: f.defaultModel } : {}),
    })
  }

  for (const p of cat) {
    if (porId.has(p.id) || !ID_VALIDO.test(p.id) || RESERVADOS.has(p.id)) continue
    const h = dialectoDeCatalogo(p)
    const baseURL = h.dialecto ? h.baseURL : quitarBarra(p.api ?? '')
    const local = !!baseURL && esLocal(baseURL)
    const variableClave = variableDeClave(p.env, p.api)
    porId.set(p.id, {
      id: p.id, nombre: p.nombre, origen: 'catalogo', dialecto: h.dialecto, ...(h.dialecto ? {} : { motivo: h.motivo }),
      baseURL, local, clave: local || !variableClave ? 'opcional' : 'necesaria', ...(variableClave ? { variableClave } : {}),
      campos: variablesDe(baseURL).map((v) => ({ variable: v, etiqueta: etiquetaDeVariable(v) })),
      ...(p.doc ? { donde: p.doc } : {}), retiene: local ? false : 'depends', ...cuenta(p.id),
    })
  }

  for (const p of o.propias ?? []) {
    porId.set(p.id, {
      id: p.id, nombre: p.nombre, origen: 'propia', dialecto: p.dialecto, baseURL: quitarBarra(p.baseURL), local: p.local,
      clave: p.conClave ? 'necesaria' : 'opcional', campos: [], retiene: p.local ? false : 'depends', modelos: 0, gratis: 0,
      ...(p.servidor ? { servidor: p.servidor } : {}),
    })
  }

  // lo encontrado en este ordenador: si ya era una conexión (Ollama, llama.cpp, LM Studio), la completa con lo que sirve
  for (const d of o.detectadas ?? []) {
    const ya = porId.get(d.id)
    const vivos = { modelos: d.modelos.length, gratis: d.modelos.length, servidor: d.servidor }
    if (ya) { porId.set(d.id, { ...ya, ...vivos, ...(ya.dialecto ? {} : { dialecto: d.dialecto, baseURL: d.baseURL }) }); continue }
    porId.set(d.id, { id: d.id, nombre: d.nombre, origen: 'local', dialecto: d.dialecto, baseURL: quitarBarra(d.baseURL), local: true,
      clave: 'opcional', campos: [], retiene: false, ...vivos })
  }
  return [...porId.values()]
}

/** Los modelos de una dirección que no está en el catálogo, con la forma del catálogo: así el elegir, el precio y el
 *  trabajo de Esme los tratan igual. Lo local es gratis; de lo demás no se sabe el precio (0, sin la marca de gratis). */
export function proveedorSintetico(c: Pick<Conexion, 'id' | 'nombre' | 'local'>, modelos: readonly ModeloVisto[]): ProveedorCatalogo {
  return {
    id: c.id, nombre: c.nombre, env: [],
    modelos: modelos.map((m): ModeloCatalogo => ({
      id: m.id, nombre: m.id, proveedor: c.id, contexto: m.contexto ?? 0, salida: 0, coste: { entrada: 0, salida: 0 },
      // no se sabe: se intenta con herramientas y, si el modelo no las admite, la conversación repite sin ellas
      herramientas: true, razonamiento: false, modalidades: ['text'], pesosAbiertos: c.local, gratis: c.local,
    })),
  }
}

export type Hechos = {
  /** La clave de esta conexión, si está guardada y se puede leer. */
  clave: (c: Conexion) => string | undefined
  /** Tus datos para su dirección. */
  campos: (id: string) => Record<string, string>
  /** Si está encontrada ahora mismo en este ordenador. */
  viva: (id: string) => boolean
}

/** Lo que le falta para usarse: «clave» o el nombre de cada dato. Vacío: se puede usar. null: no se puede (sin idioma). */
export function faltaDe(c: Conexion, h: Hechos): string[] | null {
  if (!c.dialecto) return null
  const falta: string[] = []
  if (c.clave === 'necesaria' && !h.clave(c)) falta.push('clave')
  const puestos = h.campos(c.id)
  for (const v of c.campos) if (!puestos[v.variable]?.trim()) falta.push(v.variable)
  // un servidor local del catálogo o encontrado se usa cuando está encendido; los de siempre (Ollama y llama.cpp), como
  // antes, al elegirlos; una dirección que añadiste tú, siempre (la añadiste para usarla)
  if (c.local && (c.origen === 'catalogo' || c.origen === 'local') && !h.viva(c.id)) falta.push('encendido')
  return falta
}

/** Si Esme puede elegirla sola. Lo tuyo con clave y lo que añadiste tú, sí (como siempre); lo local encontrado, solo si
 *  lo enciendes para eso: un modelo pequeño de tu ordenador no debe quitarle el trabajo a tu suscripción sin que lo pidas. */
export function automaticaPorDefecto(c: Conexion): boolean {
  return c.origen === 'propia' || !c.local
}

/** El id de una dirección nueva: «propia:» y su nombre en minúsculas, sin repetir. */
export function idDePropia(nombre: string, existentes: ReadonlySet<string>): string {
  const base = nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'servidor'
  let id = `${PREFIJO_PROPIA}${base}`
  for (let i = 2; existentes.has(id); i++) id = `${PREFIJO_PROPIA}${base}-${i}`
  return id
}

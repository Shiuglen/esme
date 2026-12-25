// El esfuerzo total (13-nov-2026). Un nivel no es un modelo: es un perfil entero que mueve a la vez cuánto razona la IA,
// con qué modelo empieza, cuántos intentos van en paralelo, cuánto se comprueba, qué hace si falla y cuánta memoria y
// cuántas fuentes entran. El esfuerzo de Claude o de GPT solo toca el razonamiento de un modelo suyo; aquí el nivel
// también decide la prueba y el precio, y se traduce a cada proveedor (proveedores.ts).
//
// Puro y sin Node: lo usan el proceso principal y la ventana. Las frases las lee la persona (vocabulario: «IA», nunca
// el nombre interno de las piezas).
//
// Los perfiles salen del genoma (genoma/genoma.ts). Una variante puede mover parte de un perfil (cuánto razona Normal,
// cuánta memoria entra en A fondo…), siempre dentro de lo que promete la frase de su nivel; lo que la persona ajusta a
// mano manda sobre la variante.
import { GENOMA_BASE, type Genoma } from '../genoma/genoma'

export type NivelEsfuerzo = 'rapido' | 'normal' | 'a-fondo' | 'maximo'
/** Lo que se puede elegir: un nivel, o que Esme lo decida con lo que le dicen tus recibos (auto.ts). */
export type EleccionEsfuerzo = NivelEsfuerzo | 'auto'

export const NIVELES: readonly NivelEsfuerzo[] = ['rapido', 'normal', 'a-fondo', 'maximo']
export const ELECCIONES: readonly EleccionEsfuerzo[] = ['auto', ...NIVELES]

/** El razonamiento en el vocabulario común (el de AI SDK 7). `provider-default`: lo que cada proveedor tiene afinado. */
export type Razonamiento = 'provider-default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const RAZONAMIENTOS: readonly Razonamiento[] = ['provider-default', 'low', 'medium', 'high', 'xhigh', 'max']
/** Con qué modelo empieza: el más barato del proveedor, la escalera (barato y sube si la prueba falla) o el más fuerte. */
export type Partida = 'barato' | 'escalera' | 'fuerte'
/** Cuánto se comprueba: el recibo; además volver a correr la prueba si quedó tapada; además la revisión de otra IA de
 *  otro proveedor; además una revisión que intenta romperlo. */
export type Comprobacion = 'recibo' | 'recomprobar' | 'revision' | 'adversaria'
/** Qué hace si la prueba falla. */
export type SiFalla = 'parar' | 'subir' | 'hasta-el-fuerte' | 'subir-y-cambiar'

export type Perfil = {
  nivel: NivelEsfuerzo
  razonamiento: Razonamiento
  partida: Partida
  /** Intentos en paralelo, de proveedores distintos (1 a 3: futuros.ts). */
  futuros: number
  comprobacion: Comprobacion
  siFalla: SiFalla
  /** Cuánta memoria entra con la tarea: 5 es lo de siempre (el presupuesto de tu mente), 0 ninguna, y cada punto más o
   *  menos son 800 fichas de contexto (presupuestoMemoria). */
  memoria: number
  /** Fuentes que se leen al investigar. */
  fuentes: number
}

/** Los perfiles de la base. Con una variante activa, los de la tarea salen de `perfilDe(nivel, ajustes, genoma)`. */
export const PERFILES: Readonly<Record<NivelEsfuerzo, Perfil>> = GENOMA_BASE.esfuerzo.perfiles

export const NOMBRE_NIVEL: Readonly<Record<EleccionEsfuerzo, string>> = {
  auto: 'Auto', rapido: 'Rápido', normal: 'Normal', 'a-fondo': 'A fondo', maximo: 'Máximo',
}

export const FRASE_NIVEL: Readonly<Record<EleccionEsfuerzo, string>> = {
  auto: 'Esme elige el nivel más bajo que, según tus tareas parecidas, suele salir comprobado, y sube si falla.',
  rapido: 'El modelo más ligero de tu IA, razonando poco y sin subir: lo más barato y lo antes posible.',
  normal: 'Empieza ligero donde se puede comprobar y sube de modelo solo si la comprobación falla.',
  'a-fondo': 'El modelo más fuerte de tu IA desde el principio, razonando mucho y con más memoria.',
  maximo: 'Varias de tus IAs a la vez, razonando al máximo y con toda la memoria; te quedas con la que pasa.',
}

export const nivelValido = (x: unknown): x is NivelEsfuerzo => typeof x === 'string' && (NIVELES as readonly string[]).includes(x)
export const eleccionValida = (x: unknown): x is EleccionEsfuerzo => x === 'auto' || nivelValido(x)

/** El de arriba y el de abajo, para subir o probar uno más barato. */
export const subirNivel = (n: NivelEsfuerzo): NivelEsfuerzo | null => NIVELES[NIVELES.indexOf(n) + 1] ?? null
export const bajarNivel = (n: NivelEsfuerzo): NivelEsfuerzo | null => (NIVELES.indexOf(n) > 0 ? NIVELES[NIVELES.indexOf(n) - 1] : null)

const PARTIDAS: readonly Partida[] = ['barato', 'escalera', 'fuerte']
const COMPROBACIONES: readonly Comprobacion[] = ['recibo', 'recomprobar', 'revision', 'adversaria']
const SI_FALLA: readonly SiFalla[] = ['parar', 'subir', 'hasta-el-fuerte', 'subir-y-cambiar']
const de = <T extends string>(valores: readonly T[], x: unknown): T | undefined => (typeof x === 'string' && (valores as readonly string[]).includes(x) ? x as T : undefined)
const entero = (x: unknown, min: number, max: number): number | undefined =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : undefined

export type Ajustes = Partial<Omit<Perfil, 'nivel'>>
export const MAX_FUTUROS_ESFUERZO = 3

/** Lo que la persona cambió a mano de un nivel, validado pieza a pieza: lo que no se entiende se ignora y el resto queda. */
export function ajustesValidos(x: unknown): Ajustes {
  const a = x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {}
  const out: Ajustes = {}
  const r = de(RAZONAMIENTOS, a.razonamiento); if (r) out.razonamiento = r
  const p = de(PARTIDAS, a.partida); if (p) out.partida = p
  const f = entero(a.futuros, 1, MAX_FUTUROS_ESFUERZO); if (f !== undefined) out.futuros = f
  const c = de(COMPROBACIONES, a.comprobacion); if (c) out.comprobacion = c
  const s = de(SI_FALLA, a.siFalla); if (s) out.siFalla = s
  const m = entero(a.memoria, 0, 30); if (m !== undefined) out.memoria = m
  const fu = entero(a.fuentes, 1, 60); if (fu !== undefined) out.fuentes = fu
  return out
}

/** El perfil de un nivel en el genoma activo, con lo que la persona le cambió encima. */
export function perfilDe(nivel: NivelEsfuerzo, ajustes?: unknown, g: Genoma = GENOMA_BASE): Perfil {
  return { ...g.esfuerzo.perfiles[nivel], ...ajustesValidos(ajustes), nivel }
}

/** La configuración de una tarea con lo que el genoma cambia de su nivel escrito en claro (`razonamiento` y `memoria`).
 *  Así cada IA lo lee de su configuración sin saber del genoma, y la tarea guarda con qué trabajó aunque mañana la
 *  variante sea otra. Lo que ya venga fijado manda; sin nivel, o sin nada distinto de la base, sale tal cual. */
export function configConGenoma(config: Record<string, string>, g: Genoma = GENOMA_BASE): Record<string, string> {
  if (!nivelValido(config.esfuerzo)) return config
  const de = g.esfuerzo.perfiles[config.esfuerzo], base = PERFILES[config.esfuerzo]
  const out = { ...config }
  if (out.razonamiento === undefined && de.razonamiento !== base.razonamiento) out.razonamiento = de.razonamiento
  if (out.memoria === undefined && de.memoria !== base.memoria) out.memoria = String(de.memoria)
  return out
}

/** El razonamiento que pide una tarea: el que se fijó a mano (`config.razonamiento`) o el de su nivel. Sin nivel, null:
 *  la tarea no pide nada y cada proveedor trabaja como siempre. */
export function razonamientoDeConfig(config: Record<string, string> | undefined, g: Genoma = GENOMA_BASE): Razonamiento | null {
  if (!config) return null
  const fijado = de(RAZONAMIENTOS, config.razonamiento)
  if (fijado) return fijado
  return nivelValido(config.esfuerzo) ? g.esfuerzo.perfiles[config.esfuerzo].razonamiento : null
}

/** Fichas de memoria que se piden a la mente para una tarea. 0: las de siempre (lo que tu mente tenga configurado); null:
 *  ninguna. Sin nivel, o en Normal, se pide lo de siempre: subir o bajar el nivel es lo único que lo cambia. */
export const FICHAS_POR_PUNTO = 800
export function presupuestoMemoria(memoria: number | undefined): number | null {
  if (memoria === undefined || memoria === PERFILES.normal.memoria) return 0
  return memoria <= 0 ? null : memoria * FICHAS_POR_PUNTO
}
/** La memoria de una tarea: la que se fijó a mano (`config.memoria`) o la de su nivel. */
export function memoriaDeConfig(config: Record<string, string> | undefined, g: Genoma = GENOMA_BASE): number | undefined {
  const m = config?.memoria !== undefined ? Number(config.memoria) : NaN
  if (Number.isInteger(m) && m >= 0 && m <= 30) return m
  return nivelValido(config?.esfuerzo) ? g.esfuerzo.perfiles[config.esfuerzo].memoria : undefined
}

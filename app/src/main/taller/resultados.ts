// El libro de resultados: lo que rindió cada tarea, una línea cada vez que acaba un turno o la aplicas.
//
// Es la memoria de la que salen la curva que baja (lo que cuesta cada resultado comprobado, por tipo de tarea y en el
// tiempo), el plan de vuelo (lo que tardó y costó lo parecido) y su precisión (lo que se calculó frente a lo que pasó).
// Vive aparte de tareas.json a propósito: descartar una tarea la quita de la lista, pero lo que costó y si salió bien
// tiene que seguir contando. Solo se añade; al leer, manda la última línea de cada tarea.
//
// Vale para cualquier encargo, no solo para código (operador, 13-nov: «nunca centrar Esme a algo»): un correo, un análisis,
// un plan o un arreglo. Por eso «comprobado» tiene dos caras: lo demostró la consola (el recibo, recibo.ts) o lo diste
// por bueno tú al aplicarlo. Sin juez y sin gastar un token.
import type { EstadoRecibo } from './recibo'
import { proveedorDe, type Forma } from '../motores/proveedor-persona'
import { tipoDe } from '../router/auto'
import { costeDe, pesoDe } from '../uso/registro'
import type { ModeloCatalogo } from '../catalogo/modelsdev'
import { nivelValido, type NivelEsfuerzo } from '../esfuerzo/niveles'
import { tapar } from '../red-de-errores'

/** De qué va una tarea, para comparar lo comparable. Una lista corta a propósito: con más cajones, menos muestras en
 *  cada uno y estimaciones peores. Abarca todo lo que se le encarga a Esme, no solo programar. */
export type TipoTarea = 'arreglar' | 'construir' | 'probar' | 'escribir' | 'investigar' | 'analizar' | 'revisar' | 'planificar' | 'ordenar' | 'conversar'
export const TIPOS: readonly TipoTarea[] = ['arreglar', 'construir', 'probar', 'escribir', 'investigar', 'analizar', 'revisar', 'planificar', 'ordenar', 'conversar']
export const NOMBRE_TIPO: Readonly<Record<TipoTarea, string>> = {
  arreglar: 'Arreglar', construir: 'Construir', probar: 'Probar', escribir: 'Escribir', investigar: 'Investigar',
  analizar: 'Analizar', revisar: 'Revisar', planificar: 'Planificar', ordenar: 'Ordenar', conversar: 'Conversar',
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
// Va antes que el resto: «arregla el informe» es arreglar, aunque nombre un escrito.
const ARREGLAR = /(?<![a-z])(arregl|corrig|corrij|repar|soluciona|resuelv|depura|fix(es|ed)?(?![a-z])|bugs?(?![a-z])|no funciona|falla(?![a-z])|roto|rota(?![a-z])|crash)/
const PROBAR = /(?<![a-z])(pruebas?|tests?|testea|cobertura|coverage|e2e)(?![a-z])/
const INVESTIGAR = /(?<![a-z])(investiga|averigua|busca (info|informacion|fuentes)|fuentes|estado del arte|que se sabe|research)/
const ANALIZAR = /(?<![a-z])(analiza (los|estos|el|la|las) (datos|numeros|cifras|ventas|resultados|metricas|logs)|datos|csv|excel|hoja de calculo|graficas?|estadistic|metricas|kpi)/
const DEL_ROUTER: Record<string, TipoTarea> = {
  planificar: 'planificar', juzgar: 'revisar', construir: 'construir', escribir: 'escribir', condensar: 'investigar',
  leer: 'investigar', ordenar: 'ordenar', enrutar: 'conversar', conversar: 'conversar',
}

/** El tipo de una tarea por lo que pide. El router decide el grueso (router/auto.ts); aquí se separan los arreglos de lo
 *  nuevo, las pruebas, la investigación y el análisis de datos, que cuestan y se comprueban de forma distinta. */
export function tipoDeTarea(texto: string): TipoTarea {
  const t = sinTildes(texto)
  if (ARREGLAR.test(t)) return 'arreglar'
  const base = DEL_ROUTER[tipoDe(texto)] ?? 'conversar'
  if ((base === 'construir' || base === 'escribir' || base === 'conversar') && PROBAR.test(t)) return 'probar'
  if (INVESTIGAR.test(t)) return 'investigar'
  if (ANALIZAR.test(t) && base !== 'construir') return 'analizar'
  return base
}

/** Un valor con su margen: lo más probable (p50) y entre qué se moverá casi siempre (lo, hi). */
export type Estimacion = { p50: number; lo: number; hi: number }
/** Lo que el libro guarda del plan de vuelo de cada tarea (plan-vuelo.ts), para que el plan rinda cuentas. */
export type PlanEnResultado = { modelo: string | null; tiempo: Estimacion; coste: Estimacion | null
  /** Lo que pasó con su primer encargo: con lo que se le compara (lo que pidas después ya no es lo que se planeó). */
  real?: { ms: number | null; coste: number | null } }

export type Fichas = { entrada: number; salida: number; cacheLectura: number; cacheEscritura: number }
/** Cómo acabó: el estado del recibo, o que no llegó a acabar (error) o lo paraste tú. */
export type EstadoResultado = EstadoRecibo | 'error' | 'parada'
// Un Record y no una lista: si EstadoRecibo gana un estado, esto no compila hasta que se diga si vale.
const ES_ESTADO: Readonly<Record<EstadoResultado, true>> = { verificado: true, falla: true, 'sin-pruebas': true, texto: true, 'sin-cambios': true, error: true, parada: true }

/** Lo que hiciste con un resultado: aceptarlo (aplicarlo, guardarlo en su rama, exportarlo o quedarte con ese futuro),
 *  deshacerlo, corregirlo (volver a escribir tras un turno acabado), volver a un turno anterior o descartarlo. */
export type QueDecidio = 'aceptar' | 'deshacer' | 'corregir' | 'volver' | 'descartar'
const ES_DECISION: Readonly<Record<QueDecidio, true>> = { aceptar: true, deshacer: true, corregir: true, volver: true, descartar: true }
export type ModoAceptar = 'carpeta' | 'rama' | 'exportada'
const ES_MODO: Readonly<Record<ModoAceptar, true>> = { carpeta: true, rama: true, exportada: true }
/** Lo que se guarda de lo que escribiste al corregir: basta para saber qué no te gustó y no engorda el libro. */
export const MAX_TEXTO_DECISION = 300
/** Las decisiones que viajan con una tarea, las últimas: van enteras en cada línea, y una tarea que no acaba nunca no
 *  puede hacer crecer el libro sin tope. Ninguna tarea real se acerca. */
export const MAX_DECISIONES = 50

/** Una decisión tuya ante un resultado, con el resultado tal como lo tenías delante. Es la semilla de tu juez (tu-juez.ts):
 *  fuera del código casi no hay consola que examine, y lo que decides es el examen. Se apunta antes de que la decisión
 *  cambie la tarea, y viaja entera en cada línea del libro porque al leer manda la última. */
export type Decision = {
  que: QueDecidio
  cuando: number
  /** Los turnos acabados que llevaba: de qué resultado hablas. */
  turno: number
  /** Cómo estaba ese resultado: su recibo, o que acabó en error o parado. */
  ante: EstadoResultado
  /** La foto del momento: la escalera cambia de modelo y volver a un turno cambia los ficheros, y la línea solo dice cómo
   *  quedó la tarea al final. Sin ellos (null en el modelo es «ninguno»), los de la línea. */
  ficheros?: number; modelo?: string | null
  /** Adónde lo llevaste al aceptarlo. Sin él, te quedaste con ese futuro tal como estaba. */
  modo?: ModoAceptar
  /** Lo que escribiste al corregir: recortado y con los secretos tapados (textoDecision). */
  texto?: string
  /** Descartarlo no fue un «no»: era uno de varios futuros que también pasó, o se cortó a medias. */
  sinCulpa?: true
}
export type Resultado = {
  v: 1
  tarea: string; titulo: string; tipo: TipoTarea
  inicio: number; fin: number
  /** El tiempo trabajando de verdad (la suma de sus turnos), no el que pasó entre que empezó y la aplicaste. null en las
   *  tareas de antes del libro: no se sabe, y no se inventa. */
  ms: number | null
  motor: string; motorNombre: string; modelo: string | null
  proveedor: string; forma: Forma
  estado: EstadoResultado; turnos: number; ficheros: number
  fichas: Fichas
  /** USD que dijo el motor. Claude Code lo da también con tu suscripción: es lo que habría costado por API. */
  coste: number | null
  /** Peldaños que subió la escalera (escalera.ts) porque la comprobación falló. */
  subidas?: number
  aplicada?: true
  arena?: string; relevoDe?: string
  /** El plan con que empezó (plan-vuelo.ts): con él se sabe si Esme acierta lo que calcula. */
  plan?: PlanEnResultado
  /** El nivel de esfuerzo con que se pidió (esfuerzo/niveles.ts): de aquí aprende Auto qué nivel basta para cada tipo. */
  esfuerzo?: NivelEsfuerzo
  /** Lo que hiciste con sus resultados, en orden: de aquí aprende tu juez (tu-juez.ts). */
  decisiones?: Decision[]  /** La huella de la variante del genoma con que trabajó (genoma/activo.ts). Sin el campo, con la base: así se ve si una
   *  variante que ganó en el banco rinde también en tu trabajo de verdad. */
  genoma?: string
}

/** Lo que el libro necesita de una tarea (taller.ts → Tarea), sin atarse a todo su tipo. */
export type TareaParaResultado = {
  id: string; titulo: string; texto: string; motor: string; motorNombre: string; modelo: string | null
  estado: string; inicio: number; fin?: number; turnos: number; trabajoMs?: number; subidas?: number
  cambios: { ficheros: number } | null; recibo?: { estado: EstadoRecibo }; aplicada?: unknown
  uso: { entrada: number; salida: number; pensamiento: number; cacheLectura?: number; cacheEscritura?: number; coste?: { cantidad: number; moneda: string } }
  arena?: string; relevoDe?: string; esfuerzo?: string
  plan?: { quien: { modelo: string | null }; tiempo: Estimacion; coste: Estimacion | null }
  contraste?: { tiempo: { real: number | null }; coste: { real: number | null } }
  decisiones?: readonly Decision[]
  genoma?: string
}

const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)

/** Cómo está el resultado de una tarea: en error o parada lo dice, aunque su último recibo fuera bueno; si no, su recibo. */
export const estadoDe = (t: Pick<TareaParaResultado, 'estado' | 'recibo'>): EstadoResultado =>
  t.estado === 'error' ? 'error' : t.estado === 'parada' ? 'parada' : t.recibo?.estado ?? 'texto'

/** La línea del libro de una tarea tal como está ahora. */
export function resultadoDe(t: TareaParaResultado, ahora: number): Resultado {
  const p = proveedorDe(t.motor, t.modelo, t.motorNombre)
  const estado = estadoDe(t)
  const coste = t.uso.coste && t.uso.coste.moneda === 'USD' && Number.isFinite(t.uso.coste.cantidad) && t.uso.coste.cantidad >= 0 ? t.uso.coste.cantidad : null
  return {
    v: 1, tarea: t.id, titulo: t.titulo, tipo: tipoDeTarea(t.texto),
    inicio: t.inicio, fin: t.fin ?? ahora, ms: typeof t.trabajoMs === 'number' && t.trabajoMs > 0 ? Math.round(t.trabajoMs) : null,
    motor: t.motor, motorNombre: t.motorNombre, modelo: t.modelo, proveedor: p.id, forma: p.forma,
    estado, turnos: t.turnos, ficheros: t.cambios?.ficheros ?? 0,
    fichas: { entrada: num(t.uso.entrada), salida: num(t.uso.salida) + num(t.uso.pensamiento), cacheLectura: num(t.uso.cacheLectura), cacheEscritura: num(t.uso.cacheEscritura) },
    coste,
    ...(t.subidas ? { subidas: t.subidas } : {}), ...(t.aplicada ? { aplicada: true as const } : {}),
    ...(t.arena ? { arena: t.arena } : {}), ...(t.relevoDe ? { relevoDe: t.relevoDe } : {}), ...(nivelValido(t.esfuerzo) ? { esfuerzo: t.esfuerzo } : {}),
    ...(t.plan ? { plan: { modelo: t.plan.quien.modelo, tiempo: soloCifras(t.plan.tiempo), coste: t.plan.coste ? soloCifras(t.plan.coste) : null,
      ...(t.contraste ? { real: { ms: t.contraste.tiempo.real, coste: t.contraste.coste.real } } : {}) } } : {}),
    ...(t.decisiones?.length ? { decisiones: t.decisiones.map((d) => ({ ...d })) } : {}),
    ...(typeof t.genoma === 'string' && t.genoma ? { genoma: t.genoma } : {}),
  }
}
const soloCifras = (e: Estimacion): Estimacion => ({ p50: e.p50, lo: e.lo, hi: e.hi })

/** Lo que escribiste al corregir, para guardarlo: los secretos tapados (red-de-errores.ts, la misma regla que el registro
 *  de errores) ANTES de recortar, porque un secreto partido por el corte ya no se reconoce y dejaría ver su principio. */
export function textoDecision(texto: string): string | undefined {
  const limpio = tapar(texto).replace(/\s+/g, ' ').trim()
  if (!limpio) return undefined
  const letras = Array.from(limpio)
  return letras.length > MAX_TEXTO_DECISION ? letras.slice(0, MAX_TEXTO_DECISION - 1).join('') + '…' : limpio
}

/** Una decisión tal como se puede leer (del libro, o de tareas.json escrito a mano o por otra versión): con lo suyo y
 *  solo lo suyo. Sin qué, cuándo, de qué turno o ante qué no se sabe lo que fue, y no vale; lo opcional que no vale se cae. */
function decisionValida(x: unknown): Decision | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Record<string, unknown>
  if (typeof d.que !== 'string' || !Object.hasOwn(ES_DECISION, d.que) || typeof d.cuando !== 'number' || !Number.isFinite(d.cuando)
    || !Number.isInteger(d.turno) || (d.turno as number) < 1 || typeof d.ante !== 'string' || !Object.hasOwn(ES_ESTADO, d.ante)) return null
  return { que: d.que as QueDecidio, cuando: d.cuando, turno: d.turno as number, ante: d.ante as EstadoResultado,
    ...(Number.isInteger(d.ficheros) && (d.ficheros as number) >= 0 ? { ficheros: d.ficheros as number } : {}),
    ...(typeof d.modelo === 'string' || d.modelo === null ? { modelo: d.modelo } : {}),
    ...(typeof d.modo === 'string' && Object.hasOwn(ES_MODO, d.modo) ? { modo: d.modo as ModoAceptar } : {}),
    ...(typeof d.texto === 'string' && d.texto ? { texto: Array.from(d.texto).slice(0, MAX_TEXTO_DECISION).join('') } : {}),
    ...(d.sinCulpa === true ? { sinCulpa: true as const } : {}) }
}

/** Las decisiones que se pueden leer, en su orden y las últimas MAX_DECISIONES. Una rota no tira las demás. */
export function decisionesValidas(x: unknown): Decision[] {
  if (!Array.isArray(x)) return []
  return x.flatMap((d) => { const v = decisionValida(d); return v ? [v] : [] }).slice(-MAX_DECISIONES)
}

const esResultado = (x: unknown): x is Resultado => {
  const r = x as Partial<Resultado> | null
  return !!r && typeof r === 'object' && r.v === 1 && typeof r.tarea === 'string' && typeof r.fin === 'number' && typeof r.estado === 'string'
    && !!r.fichas && typeof r.fichas === 'object' && typeof r.tipo === 'string' && (TIPOS as readonly string[]).includes(r.tipo)
}

// Las decisiones rotas de una línea se caen y la línea se queda: lo que costó y cómo acabó siguen valiendo.
const conDecisionesValidas = (r: Resultado): Resultado => {
  if (!Object.hasOwn(r, 'decisiones')) return r
  const { decisiones, ...resto } = r
  const validas = decisionesValidas(decisiones)
  return validas.length ? { ...resto, decisiones: validas } : resto
}

/** Lee el libro: la última línea de cada tarea, de la más antigua a la más reciente. Una línea rota no tira el resto. */
export function leerResultados(texto: string): Resultado[] {
  const ultimo = new Map<string, Resultado>()
  for (const linea of texto.split('\n')) {
    const l = linea.trim()
    if (!l) continue
    try { const r = JSON.parse(l) as unknown; if (esResultado(r)) { ultimo.delete(r.tarea); ultimo.set(r.tarea, conDecisionesValidas(r)) } } catch { /* línea ilegible */ }
  }
  return [...ultimo.values()].sort((a, b) => a.fin - b.fin)
}

/** Junta lo que dice el libro con lo que se puede reconstruir de las tareas que aún están en la lista y nunca llegaron al
 *  libro (las de antes de él). Lo del libro manda. */
export function conLasDeAntes(libro: Resultado[], tareas: readonly TareaParaResultado[], ahora: number): Resultado[] {
  const hay = new Set(libro.map((r) => r.tarea))
  const antes = tareas
    .filter((t) => !hay.has(t.id) && t.turnos > 0 && (t.estado === 'lista' || t.estado === 'error' || t.estado === 'parada'))
    .map((t) => ({ ...resultadoDe(t, ahora), ms: null }))
  return [...libro, ...antes].sort((a, b) => a.fin - b.fin)
}

/** Una tarea a ojos de quien la encargó: si su motor se quedó sin cuota y otro la siguió (relevoDe), es la misma. Suma
 *  lo que gastó cada eslabón y acaba como acabó el último. */
export function encadenar(rs: readonly Resultado[]): Resultado[] {
  const por = new Map(rs.map((r) => [r.tarea, r]))
  const raiz = (r: Resultado): string => {
    let id = r.tarea
    const vistos = new Set<string>()
    for (let x = por.get(id); x?.relevoDe && por.has(x.relevoDe) && !vistos.has(x.relevoDe); x = por.get(id)) { vistos.add(id); id = x.relevoDe }
    return id
  }
  const grupos = new Map<string, Resultado[]>()
  for (const r of rs) { const k = raiz(r); grupos.set(k, [...(grupos.get(k) ?? []), r]) }
  const out: Resultado[] = []
  for (const [k, g] of grupos) {
    if (g.length === 1) { out.push(g[0]); continue }
    g.sort((a, b) => a.fin - b.fin)
    const primero = por.get(k) ?? g[0], ultimo = g[g.length - 1]
    const suma = (f: (r: Resultado) => number) => g.reduce((s, r) => s + f(r), 0)
    const costes = g.map((r) => r.coste)
    const ms = g.map((r) => r.ms)
    out.push({
      ...ultimo, tarea: primero.tarea, titulo: primero.titulo, tipo: primero.tipo, inicio: primero.inicio,
      turnos: suma((r) => r.turnos), subidas: suma((r) => r.subidas ?? 0) || undefined,
      fichas: { entrada: suma((r) => r.fichas.entrada), salida: suma((r) => r.fichas.salida), cacheLectura: suma((r) => r.fichas.cacheLectura), cacheEscritura: suma((r) => r.fichas.cacheEscritura) },
      coste: costes.every((c) => c !== null) ? costes.reduce((s, c) => s + (c ?? 0), 0) : null,
      ms: ms.every((m) => m !== null) ? ms.reduce((s, m) => s + (m ?? 0), 0) : null,
      relevoDe: undefined,
    })
  }
  return out.sort((a, b) => a.fin - b.fin)
}

/** Para la curva: los futuros de una misma arena son una sola tarea a ojos de quien la encargó. Cuesta lo de todos,
 *  tarda lo del más lento (trabajaron a la vez) y sale como el mejor; quién la hizo, el que te quedaste (o el de arriba). */
export function juntarFuturos(rs: readonly Resultado[]): Resultado[] {
  const grupos = new Map<string, Resultado[]>()
  const out: Resultado[] = []
  for (const r of rs) {
    if (r.arena?.startsWith('futuros:')) grupos.set(r.arena, [...(grupos.get(r.arena) ?? []), r])
    else out.push(r)
  }
  for (const [arena, g] of grupos) {
    const mejor = g.find((r) => r.aplicada) ?? g.find(comprobado) ?? [...g].sort((a, b) => b.fin - a.fin)[0]
    const suma = (f: (r: Resultado) => number) => g.reduce((s, r) => s + f(r), 0)
    const costes = g.map((r) => r.coste), ms = g.map((r) => r.ms)
    out.push({
      ...mejor, tarea: arena, inicio: Math.min(...g.map((r) => r.inicio)), fin: Math.max(...g.map((r) => r.fin)),
      turnos: suma((r) => r.turnos), ficheros: mejor.ficheros,
      fichas: { entrada: suma((r) => r.fichas.entrada), salida: suma((r) => r.fichas.salida), cacheLectura: suma((r) => r.fichas.cacheLectura), cacheEscritura: suma((r) => r.fichas.cacheEscritura) },
      coste: costes.every((c) => c !== null) ? costes.reduce((s, c) => s + (c ?? 0), 0) : null,
      ms: ms.every((m) => m !== null) ? Math.max(...(ms as number[])) : null,
    })
  }
  return out.sort((a, b) => a.fin - b.fin)
}

/** ¿Salió bien de forma demostrable? Lo demostró la consola, o lo diste por bueno tú al aplicarlo (y la consola no dijo
 *  que fallaba). Un escrito no tiene pruebas que correr: aplicarlo es su comprobación. */
export const comprobado = (r: Pick<Resultado, 'estado' | 'aplicada'>): boolean =>
  r.estado === 'verificado' || (!!r.aplicada && r.estado !== 'falla' && r.estado !== 'error')

export type Precio = (motor: string, modelo: string | null) => Pick<ModeloCatalogo, 'coste'> | undefined

/** Lo que costó en USD: lo que dijo el motor o, si no lo dijo, sus fichas al precio del catálogo. null: no se sabe. */
export function costeUsd(r: Pick<Resultado, 'coste' | 'fichas' | 'motor' | 'modelo'>, precio?: Precio): number | null {
  if (r.coste !== null) return r.coste
  const pr = precio?.(r.motor, r.modelo)
  if (!pr) return null
  return costeDe({ ts: 0, proveedor: r.motor, modelo: r.modelo ?? '', origen: 'taller', ...r.fichas }, pr)
}

/** Lo que pesó, en fichas de entrada nuevas equivalentes (uso/registro.ts → pesoDe). Se sabe siempre, haya precio o no:
 *  es la unidad de quien trabaja con una suscripción, que no paga por ficha pero gasta su ventana en esa proporción. */
export function peso(r: Pick<Resultado, 'fichas'>): number {
  return pesoDe({ ts: 0, proveedor: '', modelo: '', origen: 'taller', ...r.fichas }).total
}

/** ¿Esta tarea va al libro? Las piezas internas de otra (las revisiones del consejo) cuentan en la suya, no solas. */
export const vaAlLibro = (t: { arena?: string; etiquetas?: string[] }): boolean =>
  !(t.etiquetas ?? []).includes('consejo') && !(t.arena ?? '').startsWith('consejo')

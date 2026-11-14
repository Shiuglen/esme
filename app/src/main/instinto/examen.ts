// El examen del instinto. Un modelo de decisión contesta en milisegundos, pero medido por terceros el más rápido
// acierta el 35 % (docs/investigacion: rastreo del 14-nov-2026). Así que aquí nadie decide por lo que promete: cada
// respuesta se apunta con su probabilidad y se contrasta con lo que LUEGO fue verdad (tu sí, tu no, el recibo). De ahí
// sale, por clase de decisión y por decisor, qué ha demostrado saber.
//
// Las reglas, por orden de importancia:
// 1. **Solo números.** Una línea lleva la clase, el número de opciones, la opción dicha, su probabilidad y, si acaso,
//    una huella sellada (un resumen con sal: huella.ts). Nunca la orden, el estado ni la pregunta. Cada línea se arma
//    campo a campo: lo que llegue de más no pasa al disco.
// 2. **La cota vale por muchas veces que se mire.** El examen no se pasa un día: se mira tras cada respuesta, y mirar
//    muchas veces un intervalo corriente (Wilson) acaba dando por bueno a quien no lo es. La cota de aquí sale de una
//    martingala de prueba (un e-valor, con la desigualdad de Ville): si un decisor acertara de verdad `p` o menos,
//    verle pasar de `p` en CUALQUIER momento ocurre menos de α de las veces. Cuesta más respuestas que Wilson
//    (unas 90 seguidas para un 95 %, no 59), y es el precio de mirar siempre.
// 3. **Cada opción y cada umbral, por separado.** «Cuando dice sí con 0,9 o más, acierta» es una frase distinta de
//    «cuando dice no». El umbral se aprende de los datos entre los de la REJILLA, así que el α se reparte entre ellos
//    (Bonferroni): elegir el mejor de seis no sale gratis.
// 4. **La primera verdad manda** y una pregunta sin verdad no cuenta: ni a favor ni en contra.
// 5. **Nunca rompe la app.** Si no puede escribir, calla. Rota por tamaño y guarda una generación anterior.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { seEstropea } from '../capacidades/fiabilidad'
import { mejor, type Reparto } from './preguntas'
import type { Cuenta, Tramo } from './tipos'

export type { Cuenta, Tramo } from './tipos'

export const VERSION_EXAMEN = 1
export const ALFA = 0.05                                             // lo que se tolera de dar por bueno a quien no lo es
export const REJILLA: readonly number[] = [0.5, 0.7, 0.8, 0.9, 0.95, 0.99]   // los umbrales entre los que se aprende
export const ULTIMAS = 50                                            // la ventana de «tus últimas»
const TOPE_BYTES = 2 * 1024 * 1024
const FICHERO = 'examen.jsonl', ANTERIOR = 'examen.1.jsonl'
const PUNTOS = 64                                                    // con cuántas alternativas se reparte la apuesta
const CUBOS = 10                                                     // los cubos de la calibración

// ───────────────────────── la estadística (pura) ─────────────────────────

/** El logaritmo del e-valor de «acierta más de `p0`» tras `aciertos` de `n`. Es la media de las razones de
 *  verosimilitud de PUNTOS alternativas repartidas entre `p0` y 1 (q = p0 + (1-p0)·u): cada una es una martingala de
 *  prueba si el acierto real es `p0` o menos, y su media también. Con u fijo la razón es (1 + u·r)^aciertos·(1-u)^fallos,
 *  con r = (1-p0)/p0: solo baja al subir `p0`, y por eso la cota se puede buscar partiendo en dos. */
export function lnEValor(aciertos: number, n: number, p0: number): number {
  const fallos = n - aciertos
  if (!(p0 > 0 && p0 < 1) || !(aciertos >= 0) || !(fallos >= 0)) return -Infinity
  const r = (1 - p0) / p0
  const ls: number[] = []
  let max = -Infinity
  for (let k = 0; k < PUNTOS; k++) {
    const u = (k + 0.5) / PUNTOS
    const l = aciertos * Math.log1p(u * r) + fallos * Math.log(1 - u)
    ls.push(l)
    if (l > max) max = l
  }
  let suma = 0
  for (const l of ls) suma += Math.exp(l - max)
  return max + Math.log(suma / PUNTOS)
}

const milesimas = (x: number) => Math.floor(x * 1000) / 1000   // hacia abajo: la cota nunca presume

/** «Como poco, acierta esto», y vale por muchas veces que se mire: el mayor `p0` que los datos ya han descartado
 *  con un e-valor de 1/α o más. Sin aciertos, 0. */
export function cotaSiempre(aciertos: number, n: number, alfa = ALFA): number {
  if (!(n > 0) || !(aciertos > 0) || aciertos > n || !(alfa > 0 && alfa < 1)) return 0
  const liston = Math.log(1 / alfa)
  let bajo = 0, alto = 1
  for (let i = 0; i < 40; i++) {
    const medio = (bajo + alto) / 2
    if (lnEValor(aciertos, n, medio) >= liston) bajo = medio
    else alto = medio
  }
  return milesimas(bajo)
}

/** Una respuesta ya contrastada: la opción que dijo, con cuánta seguridad, si resultó ser la buena y lo que tardó. */
export type Punto = { o: number; p: number; ok: boolean; ms?: number }
const mediana = (xs: number[]) => { if (!xs.length) return 0; const o = [...xs].sort((a, b) => a - b), m = o.length >> 1; return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2) }
const tres = (x: number) => Math.round(x * 1000) / 1000

/** La calibración esperada: en cubos de seguridad, cuánto se separa la seguridad media del acierto real. */
export function ece(puntos: readonly Punto[]): number {
  if (!puntos.length) return 0
  const cubos = Array.from({ length: CUBOS }, () => ({ n: 0, p: 0, ok: 0 }))
  for (const x of puntos) { const c = cubos[Math.min(CUBOS - 1, Math.floor(x.p * CUBOS))]; c.n++; c.p += x.p; if (x.ok) c.ok++ }
  return cubos.reduce((s, c) => s + (c.n ? Math.abs(c.ok - c.p) : 0), 0) / puntos.length
}

/** La cuenta de un decisor en una clase, de sus respuestas contrastadas en orden de tiempo. */
export function contar(puntos: readonly Punto[], opciones: number): Omit<Cuenta, 'clase' | 'decisor' | 'preguntas' | 'reparto'> {
  const aciertos = puntos.filter((x) => x.ok).length
  const rec = puntos.slice(-ULTIMAS)
  const alfa = ALFA / REJILLA.length   // el umbral se elige mirando: el α se reparte entre los candidatos
  return {
    n: puntos.length, aciertos, cota: cotaSiempre(aciertos, puntos.length),
    ece: tres(ece(puntos)), brier: tres(puntos.length ? puntos.reduce((s, x) => s + (x.p - (x.ok ? 1 : 0)) ** 2, 0) / puntos.length : 0),
    ms: mediana(puntos.flatMap((x) => (x.ms === undefined ? [] : [x.ms]))),
    ultimas: { n: rec.length, aciertos: rec.filter((x) => x.ok).length },
    estropeandose: seEstropea(puntos.map((x) => x.ok)),
    opciones: Array.from({ length: opciones }, (_, o) => REJILLA.map((umbral) => {
      const suyos = puntos.filter((x) => x.o === o && x.p >= umbral).map((x) => x.ok), bien = suyos.filter(Boolean).length
      return { umbral, n: suyos.length, aciertos: bien, cota: cotaSiempre(bien, suyos.length, alfa), estropeandose: seEstropea(suyos) }
    })),
  }
}

/** Lo que este decisor ha demostrado saber de una opción: el tramo más ancho (el que más preguntas te quita) cuya cota
 *  llega al listón y cuyas últimas respuestas no van peor que su historia. null si ninguno. */
export function loQueSabe(c: Pick<Cuenta, 'opciones'>, opcion: number, liston: number): Tramo | null {
  return (c.opciones[opcion] ?? []).find((t) => t.n > 0 && t.cota >= liston && !t.estropeandose) ?? null
}

// ───────────────────────── el libro (disco) ─────────────────────────

export type Linea =
  | { v: typeof VERSION_EXAMEN; k: 'q'; t: number; id: string; c: string; n: number; h?: string }   // una pregunta
  | { v: typeof VERSION_EXAMEN; k: 'p'; id: string; d: string; o: number; p: number; ms?: number }   // lo que dijo un decisor
  | { v: typeof VERSION_EXAMEN; k: 'v'; id: string; o: number }                                      // lo que fue verdad

const ID = /^[A-Za-z0-9_-]{4,24}$/
export const CLASE = /^[a-z0-9][a-z0-9:._-]{0,63}$/
const DECISOR = /^[A-Za-z0-9][A-Za-z0-9:._@/[\]-]{0,119}$/
export const HUELLA = /^[a-f0-9]{16}$/
const entero = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0
const proba = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1
const cuatro = (x: number) => Math.round(x * 10000) / 10000

/** Lee un libro sin fiarse de él: una línea rota, de otra versión o con algo fuera de sitio se salta. */
export function leerLineas(texto: string): Linea[] {
  const out: Linea[] = []
  for (const l of texto.split('\n')) {
    if (!l.trim()) continue
    try {
      const x = JSON.parse(l) as Record<string, unknown>
      if (x.v !== VERSION_EXAMEN || typeof x.id !== 'string' || !ID.test(x.id)) continue
      if (x.k === 'q' && entero(x.t) && typeof x.c === 'string' && CLASE.test(x.c) && entero(x.n) && x.n >= 2 && x.n <= 255) {
        out.push({ v: VERSION_EXAMEN, k: 'q', t: x.t, id: x.id, c: x.c, n: x.n, ...(typeof x.h === 'string' && HUELLA.test(x.h) ? { h: x.h } : {}) })
      } else if (x.k === 'p' && typeof x.d === 'string' && DECISOR.test(x.d) && entero(x.o) && proba(x.p)) {
        out.push({ v: VERSION_EXAMEN, k: 'p', id: x.id, d: x.d, o: x.o, p: x.p, ...(entero(x.ms) ? { ms: x.ms } : {}) })
      } else if (x.k === 'v' && entero(x.o)) out.push({ v: VERSION_EXAMEN, k: 'v', id: x.id, o: x.o })
    } catch { /* una línea a medias (un corte de luz) no tumba a las demás */ }
  }
  return out
}

type Apunte = { t: number; c: string; n: number; h?: string; dichos: Map<string, { o: number; p: number; ms?: number }>; v?: number }

/** Las preguntas con lo que dijo cada decisor y su verdad. Lo huérfano (su pregunta ya rotó) y lo repetido se ignoran:
 *  de un decisor vale lo primero que dijo y de la verdad, la primera. */
export function apuntesDe(lineas: readonly Linea[]): Map<string, Apunte> {
  const m = new Map<string, Apunte>()
  for (const l of lineas) {
    if (l.k === 'q') { if (!m.has(l.id)) m.set(l.id, { t: l.t, c: l.c, n: l.n, ...(l.h ? { h: l.h } : {}), dichos: new Map() }); continue }
    const a = m.get(l.id)
    if (!a || l.o >= a.n) continue
    if (l.k === 'p') { if (!a.dichos.has(l.d)) a.dichos.set(l.d, { o: l.o, p: l.p, ...(l.ms !== undefined ? { ms: l.ms } : {}) }) }
    else if (a.v === undefined) a.v = l.o
  }
  return m
}

/** Las cuentas de todo el libro: una por clase y decisor, de la clase con más preguntas a la que menos. */
export function cuentasDe(apuntes: ReadonlyMap<string, Apunte>): Cuenta[] {
  const clases = new Map<string, { n: number; reparto: number[]; de: Map<string, Punto[]> }>()
  for (const a of apuntes.values()) {
    if (a.v === undefined) continue
    let c = clases.get(a.c)
    if (!c) clases.set(a.c, (c = { n: a.n, reparto: [], de: new Map() }))
    if (a.n !== c.n) continue   // una clase tiene siempre las mismas opciones: lo que no cuadra no se mezcla
    c.reparto[a.v] = (c.reparto[a.v] ?? 0) + 1
    for (const [d, x] of a.dichos) {
      const puntos = c.de.get(d) ?? []
      puntos.push({ o: x.o, p: x.p, ok: x.o === a.v, ...(x.ms !== undefined ? { ms: x.ms } : {}) })
      c.de.set(d, puntos)
    }
  }
  const out: Cuenta[] = []
  for (const [clase, c] of clases) {
    const reparto = Array.from({ length: c.n }, (_, i) => c.reparto[i] ?? 0), preguntas = reparto.reduce((s, x) => s + x, 0)
    for (const [decisor, puntos] of c.de) out.push({ clase, decisor, preguntas, reparto, ...contar(puntos, c.n) })
  }
  return out.sort((a, b) => b.preguntas - a.preguntas || a.clase.localeCompare(b.clase) || b.cota - a.cota || a.decisor.localeCompare(b.decisor))
}

/** El libro del examen en `<datos>/instinto/examen.jsonl`. Al pasar del tope, el fichero pasa a `examen.1.jsonl` (que
 *  pisa al anterior) y se empieza uno nuevo: siempre queda historia reciente y nunca crece sin fin. */
export class Examen {
  private apuntes: Map<string, Apunte> | null = null
  private cache: Cuenta[] | null = null
  private costumbres: Map<string, number[]> | null = null
  private readonly ahora: () => number
  private readonly tope: number
  private readonly nuevoId: () => string
  constructor(private readonly dir: string, o: { ahora?: () => number; topeBytes?: number; nuevoId?: () => string } = {}) {
    this.ahora = o.ahora ?? Date.now
    this.tope = o.topeBytes ?? TOPE_BYTES
    this.nuevoId = o.nuevoId ?? (() => randomBytes(6).toString('base64url'))
  }

  private leer(): Map<string, Apunte> {
    if (this.apuntes) return this.apuntes
    const de = (f: string) => { try { return leerLineas(readFileSync(join(this.dir, f), 'utf8')) } catch { return [] } }
    return (this.apuntes = apuntesDe([...de(ANTERIOR), ...de(FICHERO)]))
  }

  /** Escribe la línea y dice si hubo que rotar (entonces lo de memoria se vuelve a leer del disco). */
  private escribir(l: Linea): void {
    const texto = `${JSON.stringify(l)}\n`
    let rotado = false
    try {
      mkdirSync(this.dir, { recursive: true })
      const fichero = join(this.dir, FICHERO)
      if (existsSync(fichero) && statSync(fichero).size + texto.length > this.tope) { renameSync(fichero, join(this.dir, ANTERIOR)); rotado = true }
      appendFileSync(fichero, texto, { mode: 0o600 })
    } catch { /* sin disco no hay historia, pero se sigue contando en memoria */ }
    if (rotado) { this.apuntes = null; this.leer() }   // lo más viejo se fue: la memoria dice lo mismo que el disco
    this.cache = null; this.costumbres = null
  }

  /** Apunta una pregunta y devuelve su id, con el que luego se dice qué contestó cada decisor y qué fue verdad. */
  pregunta(e: { clase: string; opciones: number; huella?: string }): string | null {
    if (typeof e.clase !== 'string' || !CLASE.test(e.clase) || !entero(e.opciones) || e.opciones < 2 || e.opciones > 255) return null
    const apuntes = this.leer()
    const id = this.nuevoId()
    if (!ID.test(id) || apuntes.has(id)) return null
    const h = typeof e.huella === 'string' && HUELLA.test(e.huella) ? e.huella : undefined
    const t = Math.max(0, Math.round(this.ahora()))
    apuntes.set(id, { t, c: e.clase, n: e.opciones, ...(h ? { h } : {}), dichos: new Map() })
    this.escribir({ v: VERSION_EXAMEN, k: 'q', t, id, c: e.clase, n: e.opciones, ...(h ? { h } : {}) })
    return id
  }

  /** Lo que un decisor contestó: se apunta la opción que más pesa y su probabilidad. De cada decisor, solo lo primero. */
  prediccion(id: string, decisor: string, reparto: Reparto, ms?: number): boolean {
    const a = this.leer().get(id)
    if (!a || typeof decisor !== 'string' || !DECISOR.test(decisor) || a.dichos.has(decisor)) return false
    if (!Array.isArray(reparto) || reparto.length !== a.n || !reparto.every(proba)) return false
    const { opcion: o, p } = mejor(reparto)
    const dicho = { o, p: cuatro(p), ...(entero(ms) ? { ms } : typeof ms === 'number' && ms > 0 ? { ms: Math.round(ms) } : {}) }
    this.escribir({ v: VERSION_EXAMEN, k: 'p', id, d: decisor, ...dicho })
    this.leer().get(id)?.dichos.set(decisor, dicho)
    return true
  }

  /** Lo que luego fue verdad. La primera manda: una segunda no la cambia. */
  verdad(id: string, opcion: number): boolean {
    const a = this.leer().get(id)
    if (!a || a.v !== undefined || !entero(opcion) || opcion >= a.n) return false
    this.escribir({ v: VERSION_EXAMEN, k: 'v', id, o: opcion })
    const b = this.leer().get(id)
    if (b) b.v = opcion
    return true
  }

  cuentas(): Cuenta[] { return (this.cache ??= cuentasDe(this.leer())) }

  /** Lo que tú contestaste, en orden, a las preguntas de esta clase con esta misma huella: de aquí vive la costumbre. */
  historia(clase: string, huella: string): number[] {
    if (!this.costumbres) {
      this.costumbres = new Map()
      for (const a of this.leer().values()) {
        if (a.v === undefined || !a.h) continue
        const k = `${a.c}|${a.h}`, xs = this.costumbres.get(k)
        if (xs) xs.push(a.v); else this.costumbres.set(k, [a.v])
      }
    }
    return this.costumbres.get(`${clase}|${huella}`) ?? []
  }
}

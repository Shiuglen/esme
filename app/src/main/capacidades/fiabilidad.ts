// La fiabilidad medida de cada capacidad. MCP, OpenAPI o una AgentCard dicen qué promete una herramienta; ninguno
// dice si funciona. Aquí se apunta cada uso —qué capacidad, si salió bien o la clase del fallo, cuánto tardó y, si fue
// dentro de una tarea, si esa tarea acabó comprobada— y de ahí sale con cuál se queda Esme.
//
// Las reglas, por orden de importancia:
// 1. **Solo números.** Ninguna línea guarda la entrada, la salida ni el mensaje de un fallo (pueden llevar datos
//    tuyos): cada línea se arma campo a campo, así que lo que un llamador pase de más no llega al disco.
// 2. **La fiabilidad es la cota inferior de Wilson** (95 %), no la tasa: 2 de 2 no es «100 % fiable», es «aún no se
//    sabe». Con 0 usos no hay cifra; para elegir, lo nuevo entra con 0,5 y se prueba igual.
// 3. **«Se está estropeando»**: las últimas N van peor que su historia (la cota superior de las últimas queda por
//    debajo de la cota inferior de antes: los dos intervalos ya no se tocan), y solo con un mínimo de usos: una mala racha corta no es una tendencia.
// 4. **Nunca rompe la app.** Si no puede escribir, calla. Rota por tamaño y guarda una generación anterior.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ClaseFallo, Fiabilidad } from './tipos'

export const VERSION_USOS = 1
export const CLASES_FALLO: readonly ClaseFallo[] = ['entrada', 'credencial', 'rechazo', 'servidor', 'red', 'tiempo', 'jaula', 'otro']
export const ULTIMAS = 10          // la ventana de «las últimas»
export const MINIMO = 20           // con menos usos no se dice que algo se estropea
export const PRIOR_NUEVA = 0.5     // lo que vale para elegir una capacidad sin historial
const Z = 1.96                     // 95 %
const TOPE_BYTES = 2 * 1024 * 1024
const FICHERO = 'usos.jsonl', ANTERIOR = 'usos.1.jsonl'

/** El intervalo de Wilson de una proporción: lo que de verdad se sabe con `n` observaciones. */
export function intervaloWilson(exitos: number, n: number, z = Z): { bajo: number; alto: number } {
  if (!(n > 0)) return { bajo: 0, alto: 1 }
  const p = Math.min(1, Math.max(0, exitos / n)), z2 = z * z
  const centro = p + z2 / (2 * n)
  const margen = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
  const div = 1 + z2 / n
  return { bajo: Math.max(0, (centro - margen) / div), alto: Math.min(1, (centro + margen) / div) }
}
/** La cota inferior: «como poco, acierta esto». Sin usos, 0. */
export const wilson = (exitos: number, n: number, z = Z): number => (n > 0 ? intervaloWilson(exitos, n, z).bajo : 0)

/** ¿Las últimas van peor que su historia? `resultados` va en orden de tiempo. */
export function seEstropea(resultados: boolean[], o: { ultimas?: number; minimo?: number } = {}): boolean {
  const ultimas = o.ultimas ?? ULTIMAS, minimo = o.minimo ?? MINIMO
  if (resultados.length < Math.max(minimo, ultimas + 1)) return false
  const recientes = resultados.slice(-ultimas), antes = resultados.slice(0, -ultimas)
  const bien = (xs: boolean[]) => xs.filter(Boolean).length
  // los dos intervalos de Wilson ya no se tocan: un fallo suelto tras una racha limpia no basta
  return intervaloWilson(bien(recientes), recientes.length).alto < intervaloWilson(bien(antes), antes.length).bajo
}

export type Uso = { t: number; c: string; ok: boolean; fallo?: ClaseFallo; ms: number; tarea?: string; comprobada?: boolean }
export type Linea =
  | { v: typeof VERSION_USOS; k: 'uso'; t: number; c: string; ok: 0 | 1; f?: ClaseFallo; ms: number; tarea?: string }
  | { v: typeof VERSION_USOS; k: 'fin'; t: number; tarea: string; ok: 0 | 1 }

const CLAVE_TAREA = /^[a-z0-9]{1,32}$/
const entero = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0)

/** La línea de un uso, campo a campo: de lo que llegue de más (la entrada, la salida, un mensaje) no pasa nada. */
export function lineaDeUso(u: { c: string; ok: boolean; fallo?: ClaseFallo; ms: number; tarea?: string }, t: number): Linea | null {
  if (typeof u.c !== 'string' || !u.c || u.c.length > 200 || /[\n\r]/.test(u.c)) return null
  const f = !u.ok && CLASES_FALLO.includes(u.fallo as ClaseFallo) ? (u.fallo as ClaseFallo) : undefined
  return { v: VERSION_USOS, k: 'uso', t: entero(t), c: u.c, ok: u.ok ? 1 : 0, ...(u.ok ? {} : { f: f ?? 'otro' }), ms: entero(u.ms),
    ...(typeof u.tarea === 'string' && CLAVE_TAREA.test(u.tarea) ? { tarea: u.tarea } : {}) }
}

/** Lee un fichero de usos sin fiarse de él: una línea rota o de otra versión se salta. */
export function leerLineas(texto: string): Linea[] {
  const out: Linea[] = []
  for (const l of texto.split('\n')) {
    if (!l.trim()) continue
    try {
      const x = JSON.parse(l) as Record<string, unknown>
      if (x.v !== VERSION_USOS || typeof x.t !== 'number') continue
      if (x.k === 'uso' && typeof x.c === 'string' && (x.ok === 0 || x.ok === 1) && typeof x.ms === 'number') {
        out.push({ v: VERSION_USOS, k: 'uso', t: x.t, c: x.c, ok: x.ok, ms: x.ms, ...(CLASES_FALLO.includes(x.f as ClaseFallo) ? { f: x.f as ClaseFallo } : {}),
          ...(typeof x.tarea === 'string' ? { tarea: x.tarea } : {}) })
      } else if (x.k === 'fin' && typeof x.tarea === 'string' && (x.ok === 0 || x.ok === 1)) out.push({ v: VERSION_USOS, k: 'fin', t: x.t, tarea: x.tarea, ok: x.ok })
    } catch { /* una línea a medias (un corte de luz) no tumba a las demás */ }
  }
  return out
}

/** Los usos, cada uno con cómo acabó su tarea: el «fin» de una tarea marca los usos suyos que aún no tenían veredicto. */
export function usosDe(lineas: Linea[]): Uso[] {
  const usos: Uso[] = [], abiertos = new Map<string, Uso[]>()
  for (const l of lineas) {
    if (l.k === 'fin') { for (const u of abiertos.get(l.tarea) ?? []) u.comprobada = l.ok === 1; abiertos.delete(l.tarea); continue }
    const u: Uso = { t: l.t, c: l.c, ok: l.ok === 1, ms: l.ms, ...(l.f ? { fallo: l.f } : {}), ...(l.tarea ? { tarea: l.tarea } : {}) }
    usos.push(u)
    if (l.tarea) abiertos.set(l.tarea, [...(abiertos.get(l.tarea) ?? []), u])
  }
  return usos
}

const mediana = (xs: number[]) => { if (!xs.length) return 0; const o = [...xs].sort((a, b) => a - b), m = o.length >> 1; return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2) }
const tres = (x: number) => Math.round(x * 1000) / 1000

/** La cuenta de cada capacidad. Un fallo cuenta sea de quien sea (también una entrada mal puesta: una capacidad cuyo
 *  esquema confunde a la IA es, de hecho, menos fiable); el desglose por clase dice el porqué. */
export function resumir(usos: Uso[], o: { ultimas?: number; minimo?: number } = {}): Fiabilidad[] {
  const ultimas = o.ultimas ?? ULTIMAS
  const por = new Map<string, Uso[]>()
  for (const u of usos) por.set(u.c, [...(por.get(u.c) ?? []), u])
  return [...por.entries()].map(([id, xs]) => {
    const bien = xs.filter((u) => u.ok).length, rec = xs.slice(-ultimas)
    const fallos: Fiabilidad['fallos'] = {}
    for (const u of xs) if (!u.ok) fallos[u.fallo ?? 'otro'] = (fallos[u.fallo ?? 'otro'] ?? 0) + 1
    // una tarea cuenta una vez por capacidad, con su último veredicto
    const veredictos = new Map<string, boolean>()
    for (const u of xs) if (u.tarea && u.comprobada !== undefined) veredictos.set(u.tarea, u.comprobada)
    const comprobadas = [...veredictos.values()].filter(Boolean).length
    return { id, usos: xs.length, bien, fiabilidad: tres(wilson(bien, xs.length)), tasa: tres(bien / xs.length), fallos,
      ms: mediana(xs.map((u) => u.ms)), ultimo: xs[xs.length - 1].t,
      recientes: { usos: rec.length, bien: rec.filter((u) => u.ok).length },
      estropeandose: seEstropea(xs.map((u) => u.ok), o),
      tareas: { comprobadas, fallidas: veredictos.size - comprobadas } }
  })
}

/** Con qué nota compite una capacidad al elegir: su cota de Wilson; sin historial, 0,5 (lo nuevo se prueba); y si se
 *  está estropeando, la mitad: lo que funcionaba ayer no gana hoy solo por su pasado. */
export const notaParaElegir = (f: Fiabilidad | null | undefined): number =>
  (f && f.usos > 0 ? f.fiabilidad : PRIOR_NUEVA) * (f?.estropeandose ? 0.5 : 1)

/** De más fiable a menos; a igualdad, la más usada y luego la más rápida. */
export const ranking = (fs: Fiabilidad[]): Fiabilidad[] =>
  [...fs].sort((a, b) => b.fiabilidad - a.fiabilidad || b.usos - a.usos || a.ms - b.ms || a.id.localeCompare(b.id))

/** El libro de usos en `<datos>/capacidades/usos.jsonl`. Al pasar del tope, el fichero pasa a `usos.1.jsonl` (que pisa
 *  al anterior) y se empieza uno nuevo: siempre queda historia reciente y nunca crece sin fin. */
export class LibroDeUsos {
  private cache: Linea[] | null = null
  private cuentas: Fiabilidad[] | null = null
  private readonly ahora: () => number
  private readonly tope: number
  constructor(private readonly dir: string, o: { ahora?: () => number; topeBytes?: number } = {}) {
    this.ahora = o.ahora ?? Date.now
    this.tope = o.topeBytes ?? TOPE_BYTES
  }

  private lineas(): Linea[] {
    if (this.cache) return this.cache
    const leer = (f: string) => { try { return leerLineas(readFileSync(join(this.dir, f), 'utf8')) } catch { return [] } }
    return (this.cache = [...leer(ANTERIOR), ...leer(FICHERO)])
  }

  private escribir(l: Linea | null): void {
    if (!l) return
    const texto = `${JSON.stringify(l)}\n`
    this.lineas()                                   // lo de antes, ya en memoria: si el disco falla, se sigue contando
    let rotado = false, escrito = false
    try {
      mkdirSync(this.dir, { recursive: true })
      const fichero = join(this.dir, FICHERO)
      if (existsSync(fichero) && statSync(fichero).size + texto.length > this.tope) { renameSync(fichero, join(this.dir, ANTERIOR)); rotado = true }
      appendFileSync(fichero, texto, { mode: 0o600 })
      escrito = true
    } catch { /* sin disco no hay historia, pero la capacidad se usa igual */ }
    if (rotado) { this.cache = null; this.lineas() }   // lo más viejo se fue: la memoria dice lo mismo que el disco
    if (!rotado || !escrito) this.cache!.push(l)
    this.cuentas = null
  }

  apuntar(u: { c: string; ok: boolean; fallo?: ClaseFallo; ms: number; tarea?: string }): void { this.escribir(lineaDeUso(u, this.ahora())) }

  /** La tarea acabó y su recibo dice si quedó comprobada: lo heredan los usos que hizo. */
  cerrarTarea(tarea: string, comprobada: boolean): void {
    if (!CLAVE_TAREA.test(tarea)) return
    // solo si tiene usos sin veredicto: el taller avisa de cada cambio y una tarea no se cierra dos veces
    let pendiente = false
    for (const l of this.lineas()) if (l.tarea === tarea) pendiente = l.k === 'uso'
    if (!pendiente) return
    this.escribir({ v: VERSION_USOS, k: 'fin', t: entero(this.ahora()), tarea, ok: comprobada ? 1 : 0 })
  }

  usos(): Uso[] { return usosDe(this.lineas()) }
  fiabilidad(id?: string): Fiabilidad[] {
    const todas = (this.cuentas ??= ranking(resumir(this.usos())))
    return id === undefined ? todas : todas.filter((f) => f.id === id)
  }
  de(id: string): Fiabilidad | null { return this.fiabilidad(id)[0] ?? null }
}

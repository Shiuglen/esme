// Registro de uso (JSONL solo-añadir), coste, presupuesto con avisos y previsión de cuotas.
import { appendFileSync, readFileSync, existsSync, openSync, readSync, closeSync, statSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ModeloCatalogo } from '../catalogo/modelsdev'
import { etiqueta, proveedorDe, type Proveedor } from '../motores/proveedor-persona'

export type Consumo = { ts: number; proveedor: string; modelo: string; entrada: number; salida: number; cacheLectura?: number; cacheEscritura?: number
  ahorradosMemoria?: number; nivel?: 'alto' | 'medio' | 'bajo'; origen: 'chat' | 'taller' | 'router' | 'arena'; tarea?: string; titulo?: string
  costeDirecto?: { cantidad: number; moneda: string }     // el motor reportó su propio coste (usage del ACP): se respeta tal cual, no se recalcula
  llamadas?: number; base?: number }   // las llamadas al modelo de este turno, y lo que leyó la primera de la tarea antes de trabajar (la mochila)
type Precio = Pick<ModeloCatalogo, 'coste'>

const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

export function costeDe(c: Consumo, m?: Precio): number {
  // Lo que el motor mismo dijo haber costado manda sobre el catálogo.
  if (c.costeDirecto) {
    if (c.costeDirecto.moneda === 'USD' && Number.isFinite(n(c.costeDirecto.cantidad))) return n(c.costeDirecto.cantidad)
    return 0
  }
  if (!m) return 0
  const k = m.coste
  const usd = (n(c.entrada) * n(k.entrada) + n(c.salida) * n(k.salida)
    + n(c.cacheLectura) * n(k.cacheLectura ?? k.entrada) + n(c.cacheEscritura) * n(k.cacheEscritura ?? k.entrada)) / 1e6
  return Number.isFinite(usd) ? usd : 0
}

// El peso pone todo en la misma unidad, fichas de entrada nuevas, para ver adónde se va una tarea aunque no haya
// factura (con una suscripción no se paga por ficha, pero el límite se gasta en esta proporción). Es la cuenta de
// scripts/gasto_sesiones.py: leer de nuevas 1, escribir en la caché 1,25, releer de la caché 0,1 y la respuesta 5,
// los multiplicadores que publica Anthropic. Aquí no se sabe si la caché escrita es de 5 minutos o de 1 hora (esa
// pesa 2): se toma la de 5, así que el peso de lo escrito es un suelo. No es dinero: no compara un modelo caro con
// uno barato; para eso está el coste.
export const PESOS = { fresca: 1, escrita: 1.25, releida: 0.1, salida: 5 } as const

/** Las cuatro partes del peso de un consumo. Suman el total. */
export type Partes = { releer: number; nuevo: number; cache: number; respuesta: number }
const sinPeso = (): Partes => ({ releer: 0, nuevo: 0, cache: 0, respuesta: 0 })
const sumar = (a: Partes, b: Partes) => { a.releer += b.releer; a.nuevo += b.nuevo; a.cache += b.cache; a.respuesta += b.respuesta }

/** Cuánto pesa un consumo y en qué se fue: releer la conversación, leer de nuevas, guardar en la caché y responder.
 *  Con el precio del modelo, los multiplicadores salen de ese precio (cada proveedor cobra la caché y la salida a su
 *  manera); sin precio, o gratis, los de PESOS. */
export function pesoDe(c: Consumo, m?: Precio): Partes & { total: number } {
  const k = m?.coste, e = n(k?.entrada)
  const p = k && e > 0 && n(k.salida) > 0
    ? { fresca: 1, escrita: n(k.cacheEscritura ?? e) / e, releida: n(k.cacheLectura ?? e) / e, salida: n(k.salida) / e }
    : PESOS
  const pos = (x: unknown) => Math.max(0, n(x))
  const releer = pos(c.cacheLectura) * p.releida, nuevo = pos(c.entrada) * p.fresca, cache = pos(c.cacheEscritura) * p.escrita, respuesta = pos(c.salida) * p.salida
  return { total: releer + nuevo + cache + respuesta, releer, nuevo, cache, respuesta }
}
// Cuántos turnos de cada tarea viajan a la ventana para pintarla turno a turno: los últimos.
const TURNOS_A_LA_VISTA = 60

/** Los nombres que el registro no guarda: el de un motor (un agente con su configuración), el del proveedor de una
 *  clave, y si ese proveedor es de los que no piden clave (un modelo local). */
export type Nombres = { motor?: (id: string) => string | undefined; api?: (id: string) => string | undefined; sinClave?: (id: string) => boolean }

/** De dónde salen esos nombres. La clave se llama como en el catálogo, que es como el motor propio firma sus modelos
 *  («… · OpenRouter»): así el chat y el Taller con la misma clave son un solo proveedor. Sin catálogo, el nombre de casa. */
export function nombresDe(o: { catalogo: readonly { id: string; nombre: string }[]; claves: readonly { id: string; label: string; needsKey?: boolean }[]
  motores: readonly { id: string; nombre: string }[] }): Nombres {
  return {
    motor: (id) => o.motores.find((m) => m.id === id)?.nombre,
    api: (id) => o.catalogo.find((p) => p.id === id)?.nombre ?? o.claves.find((p) => p.id === id)?.label,
    sinClave: (id) => o.claves.find((p) => p.id === id)?.needsKey === false,
  }
}

/** A quién se le paga cada consumo, como lo ve la persona: «Claude · tu suscripción», nunca el CLI (operador, 9-nov).
 *  El Taller anota el motor que lanzó; el chat con un agente, `acp:` y su motor; el chat con tu clave, el proveedor
 *  de la API. El motor propio dice de quién es la clave en el nombre de su modelo. */
export function personaDe(c: Pick<Consumo, 'proveedor' | 'modelo' | 'origen'>, nombres: Nombres = {}): Proveedor {
  const acp = c.proveedor.startsWith('acp:')
  if (acp || c.origen === 'taller' || c.origen === 'arena') {
    const motor = acp ? c.proveedor.slice(4) : c.proveedor
    // el chat con un agente guarda el nombre del motor donde iría el modelo
    return proveedorDe(motor, acp ? null : c.modelo, nombres.motor?.(motor) ?? (acp ? c.modelo : undefined))
  }
  const nombre = nombres.api?.(c.proveedor) ?? c.proveedor
  // un modelo local no tiene clave que nombrar: sale con su nombre, como un agente
  if (nombres.sinClave?.(c.proveedor)) return { id: `agente:${c.proveedor}`, nombre, forma: 'agente' }
  return { id: `clave:${nombre.toLowerCase()}`, nombre, forma: 'clave' }
}
// El motor dijo algo de su caché: sin eso, lo releído no es 0, es que no se sabe (va dentro de la entrada).
const cuentaCache = (c: Consumo) => c.cacheLectura !== undefined || c.cacheEscritura !== undefined

const dia = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const tokensDe = (c: Consumo) => n(c.entrada) + n(c.salida) + n(c.cacheLectura) + n(c.cacheEscritura)

export class RegistroUso {
  constructor(private archivo: string) {}
  private terminaEnSalto(): boolean {
    try { const t = statSync(this.archivo).size; if (!t) return true; const fd = openSync(this.archivo, 'r'); const b = Buffer.alloc(1); readSync(fd, b, 0, 1, t - 1); closeSync(fd); return b[0] === 10 } catch { return true }
  }
  anotar(c: Consumo): void {
    mkdirSync(dirname(this.archivo), { recursive: true })
    // Si una línea previa quedó a medias (corte de luz), empieza en línea nueva para no corromper la siguiente.
    appendFileSync(this.archivo, (this.terminaEnSalto() ? '' : '\n') + JSON.stringify(c) + '\n')
  }
  leer(desde = -Infinity, hasta = Infinity): Consumo[] {
    if (!existsSync(this.archivo)) return []
    const out: Consumo[] = []
    for (const l of readFileSync(this.archivo, 'utf8').split('\n')) {
      if (!l.trim()) continue
      try { const c = JSON.parse(l) as Consumo; if (c && typeof c.ts === 'number' && c.ts >= desde && c.ts <= hasta) out.push(c) } catch { /* línea corrupta */ }
    }
    return out
  }
  resumen(o: { desde: number; hasta: number; precio: (proveedor: string, modelo: string) => Precio | undefined; nombres?: Nombres }) {
    let costeUSD = 0, tokens = 0, ahorradosMemoria = 0, peso = 0
    const partes = sinPeso()
    const pm = new Map<string, { proveedor: string; de: string; modelo: string; costeUSD: number; tokens: number; llamadas: number }>()
    const pd = new Map<string, { dia: string; costeUSD: number; tokens: number }>()
    const pp = new Map<string, Partes & { proveedor: string; nombre: string; corto: string; llamadas: number; tokens: number; costeUSD: number; peso: number; conCache: boolean }>()
    const pt = new Map<string, Partes & { tarea: string; titulo: string; motor: string; proveedor: string; corto: string; modelo: string; costeUSD: number; tokens: number; turnos: number; ultimo: number
      peso: number; conCache: boolean; porTurno: Partes[]; llamadas: number; releidas: number; base?: number }>()
    for (const c of this.leer(o.desde, o.hasta)) {
      const pr = o.precio(c.proveedor, c.modelo), u = costeDe(c, pr), t = tokensDe(c), w = pesoDe(c, pr), cache = cuentaCache(c)
      costeUSD += u; tokens += t; ahorradosMemoria += n(c.ahorradosMemoria); peso += w.total; sumar(partes, w)
      // Por proveedor como lo ve la persona: el mismo desde el chat y desde el Taller, y por el motor que sea, es uno solo.
      const quien = personaDe(c, o.nombres), kp = quien.id
      const p = pp.get(kp) ?? { proveedor: kp, nombre: etiqueta(quien), corto: quien.nombre, llamadas: 0, tokens: 0, costeUSD: 0, peso: 0, ...sinPeso(), conCache: false }
      p.llamadas++; p.tokens += t; p.costeUSD += u; p.peso += w.total; sumar(p, w); p.conCache ||= cache; pp.set(kp, p)
      const km = `${c.proveedor}\u0000${c.modelo}`
      const m = pm.get(km) ?? { proveedor: c.proveedor, de: quien.nombre, modelo: c.modelo, costeUSD: 0, tokens: 0, llamadas: 0 }
      m.costeUSD += u; m.tokens += t; m.llamadas++; pm.set(km, m)
      const kd = dia(c.ts), d = pd.get(kd) ?? { dia: kd, costeUSD: 0, tokens: 0 }
      d.costeUSD += u; d.tokens += t; pd.set(kd, d)
      // Las historias del Taller: cada tarea es una fila; el chat no lleva tarea y no entra aquí.
      if (c.tarea) {
        const kt = `${c.origen}\u0000${c.tarea}`
        const h = pt.get(kt) ?? { tarea: c.tarea, titulo: c.titulo ?? '', motor: c.proveedor, proveedor: etiqueta(quien), corto: quien.nombre, modelo: c.modelo, costeUSD: 0, tokens: 0, turnos: 0, ultimo: c.ts, peso: 0, ...sinPeso(), conCache: false, porTurno: [], llamadas: 0, releidas: 0 }
        h.costeUSD += u; h.tokens += t; h.turnos++; h.ultimo = Math.max(h.ultimo, c.ts); h.titulo = c.titulo || h.titulo
        h.peso += w.total; sumar(h, w); h.conCache ||= cache
        // las llamadas al modelo y lo releído, en fichas, y la base de la tarea: con eso la vista pesa la mochila
        h.llamadas += n(c.llamadas); h.releidas += n(c.cacheLectura); h.base ??= c.base || undefined
        // cada consumo de una tarea es un turno: así se ve crecer lo releído
        h.porTurno.push({ releer: w.releer, nuevo: w.nuevo, cache: w.cache, respuesta: w.respuesta }); if (h.porTurno.length > TURNOS_A_LA_VISTA) h.porTurno.shift()
        pt.set(kt, h)
      }
    }
    return { costeUSD, tokens, ahorradosMemoria, peso, ...partes,
      porProveedor: [...pp.values()].sort((a, b) => b.peso - a.peso),
      porModelo: [...pm.values()].sort((a, b) => b.costeUSD - a.costeUSD),
      porDia: [...pd.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
      porTarea: [...pt.values()].sort((a, b) => b.ultimo - a.ultimo) }
  }
}

export type Presupuesto = { diarioUSD?: number; mensualUSD?: number; avisos: number[] }

export function evaluarPresupuesto(gastoHoy: number, gastoMes: number, p: Presupuesto):
  { estado: 'ok' | 'aviso' | 'limite'; umbral?: number; cual?: 'diario' | 'mensual' } {
  const umbrales = [...new Set([...p.avisos, 1])].sort((a, b) => a - b)
  let mejor: { umbral: number; cual: 'diario' | 'mensual' } | undefined
  for (const [cual, gasto, tope] of [['diario', gastoHoy, p.diarioUSD], ['mensual', gastoMes, p.mensualUSD]] as const) {
    if (!tope || tope <= 0) continue
    const frac = n(gasto) / tope
    const u = umbrales.filter(x => frac >= x).pop()
    if (u !== undefined && (!mejor || u > mejor.umbral)) mejor = { umbral: u, cual }
  }
  if (!mejor) return { estado: 'ok' }
  return { estado: mejor.umbral >= 1 ? 'limite' : 'aviso', ...mejor }
}

const HORA = 3600e3

export function preverCuota(muestras: { ts: number; restante: number }[], reinicio?: number):
  { ritmoPorHora: number; agotaEn?: number; llegaAlReinicio: boolean } {
  const ms = [...muestras].sort((a, b) => a.ts - b.ts)
  const sinRitmo = { ritmoPorHora: 0, agotaEn: undefined, llegaAlReinicio: true }
  if (ms.length < 2) return sinRitmo
  const k = ms.length, mx = ms.reduce((s, m) => s + m.ts, 0) / k, my = ms.reduce((s, m) => s + m.restante, 0) / k
  const sxx = ms.reduce((s, m) => s + (m.ts - mx) ** 2, 0), sxy = ms.reduce((s, m) => s + (m.ts - mx) * (m.restante - my), 0)
  if (sxx === 0) return sinRitmo
  const pendiente = sxy / sxx            // fracción por ms (negativa si gasta)
  const ritmoPorHora = -pendiente * HORA
  if (!(ritmoPorHora > 0)) return { ritmoPorHora, agotaEn: undefined, llegaAlReinicio: true }
  const agotaEn = Math.max(mx - my / pendiente, ms[k - 1].ts)
  return { ritmoPorHora, agotaEn, llegaAlReinicio: reinicio !== undefined && agotaEn >= reinicio }
}

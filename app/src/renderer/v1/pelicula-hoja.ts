// La película de una tarea en la hoja (main/taller/pelicula.ts la monta): las cuentas puras de la vista. Qué fotograma
// toca en cada instante de la línea de tiempo, qué fichero enseñar y cómo quedó, cómo se cuenta cada paso en una frase y
// dónde van las marcas que cuentan la historia (el relevo, la memoria, el recibo, los fallos).
import type { CambioFichero, ClaseFotograma, Fotograma, Pelicula } from '../../main/taller/pelicula'
import { describirHerramienta } from '../taller/linea'
import { motivoFin } from '../taller/vista'

/** El fotograma que se ve en el instante `t`: el último que ya empezó (el primero, si aún no empezó ninguno). */
export function indiceEn(fotos: readonly Fotograma[], t: number): number {
  let lo = 0, hi = fotos.length - 1, r = 0
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (fotos[m]!.t <= t) { r = m; lo = m + 1 } else hi = m - 1
  }
  return r
}

/** El fichero que enseñar en el fotograma `i`: el último que cambió hasta ahí (con su texto), y si cambió justo ahora. */
export function ficheroEn(fotos: readonly Fotograma[], i: number): { foto: number; cambio: CambioFichero; ahora: boolean } | null {
  for (let k = Math.min(i, fotos.length - 1); k >= 0; k--) {
    const c = fotos[k]!.cambios?.find((x) => x.despues !== undefined || x.antes !== undefined)
    if (c) return { foto: k, cambio: c, ahora: k === i }
  }
  return null
}

/** Cómo se cuenta un fotograma en una frase, como en la hoja. */
export function fraseDe(f: Fotograma): string {
  if (f.clase === 'herramienta' && f.herramienta) {
    const h = f.herramienta
    const d = describirHerramienta({ tipo: 'herramienta', clave: h.id, id: h.id, titulo: h.titulo ?? '', estado: h.estado ?? '',
      ...(h.clase ? { clase: h.clase } : {}), ...(h.nombre ? { nombre: h.nombre } : {}), ...(h.rutas ? { rutas: h.rutas } : {}), ...(h.detalle ? { detalle: h.detalle } : {}) })
    return [d.texto, d.objeto ?? d.codigo].filter(Boolean).join(' ')
  }
  if (f.clase === 'fin') return f.ms ? `${motivoFin(f.estado ?? '')} en ${duracionDicha(f.ms)}` : motivoFin(f.estado ?? '')
  return f.texto
}

/** Lo que se pone en la línea de tiempo: dónde (de 0 a 1) y qué. Los pedidos marcan dónde empieza cada turno. */
export type Marca = { pos: number; foto: number; clase: ClaseFotograma; texto: string; estado?: string }
const MARCAN = new Set<ClaseFotograma>(['pedido', 'relevo', 'modelo', 'recuerdo', 'aprendido', 'recibo', 'retomada', 'fallo', 'permiso'])
export function marcasDe(p: Pelicula): Marca[] {
  const d = Math.max(1, p.duracion)
  return p.fotogramas.filter((f) => MARCAN.has(f.clase)).map((f) => ({ pos: Math.min(1, f.t / d), foto: f.n, clase: f.clase, texto: fraseDe(f), ...(f.estado ? { estado: f.estado } : {}) }))
}

/** Las esperas que se dicen en voz alta: la película las recorta, pero pasaron. */
export const ESPERA_QUE_SE_DICE_MS = 5 * 60_000

/** Un momento que se queda con la sala entera, como un rótulo de cine: la espera larga antes de un pedido, el cambio de
 *  manos a otro proveedor, el recibo de la comprobación y lo que aprendió. Lo demás se cuenta en el guion. */
export type Momento =
  | { tipo: 'espera'; ms: number }
  | { tipo: 'relevo'; de: string; a: string; texto: string }
  | { tipo: 'recibo'; estado: 'verificado' | 'falla'; texto: string }
  | { tipo: 'aprendido'; texto: string }
export function momentoDe(p: Pick<Pelicula, 'fotogramas' | 'cortes'>, i: number): Momento | null {
  const f = p.fotogramas[i]
  if (!f) return null
  const antes = p.fotogramas[i - 1]
  if (f.clase === 'relevo') return f.estado === 'proveedor' && antes && antes.proveedor !== f.proveedor ? { tipo: 'relevo', de: antes.proveedor, a: f.proveedor, texto: f.texto } : null
  // solo el recibo que dice algo: pasó o no pasó (sin pruebas o sin cambios se cuenta en el guion)
  if (f.clase === 'recibo') return f.estado === 'verificado' || f.estado === 'falla' ? { tipo: 'recibo', estado: f.estado, texto: f.texto } : null
  if (f.clase === 'aprendido') return { tipo: 'aprendido', texto: f.texto.replace(/^Aprendí: /, '') }
  // el primer paso después de un silencio recortado: ahí pasó tiempo de verdad
  const corte = antes ? p.cortes.find((c) => antes.t <= c.t && c.t < f.t) : undefined
  return corte && corte.ms >= ESPERA_QUE_SE_DICE_MS ? { tipo: 'espera', ms: corte.ms } : null
}

/** Un rato dicho como lo diría una persona: «49 segundos», «un minuto», «2 minutos», «41 minutos», «3 horas», «2 días». */
export function duracionDicha(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return s === 1 ? 'un segundo' : `${s} segundos`
  const min = Math.round(ms / 60_000)
  if (min < 60) return min === 1 ? 'un minuto' : `${min} minutos`
  const h = Math.round(min / 60)
  if (h < 48) return h === 1 ? 'una hora' : `${h} horas`
  return `${Math.round(h / 24)} días`
}

/** El reloj de la película: 0:07, 1:24, 1:02:03. */
export function reloj(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`
}

/** Una línea del fichero tal como quedó: igual, la que entró, la que salió, o un pliegue de las que no cambian. */
export type LineaCambio = { tipo: 'igual' | 'mas' | 'menos'; texto: string; a?: number; n?: number } | { tipo: 'pliegue'; lineas: number }
const MAX_LINEAS_LCS = 1_200

/** El cambio línea a línea (subsecuencia común más larga), con `contexto` líneas alrededor de lo cambiado y el resto plegado. */
export function lineasDeCambio(antes: string | undefined, despues: string | undefined, contexto = 3): LineaCambio[] {
  const a = antes ? antes.split('\n') : [], d = despues ? despues.split('\n') : []
  let crudo: { tipo: 'igual' | 'mas' | 'menos'; texto: string }[]
  if (!a.length) crudo = d.map((texto) => ({ tipo: 'mas' as const, texto }))
  else if (a.length * d.length > MAX_LINEAS_LCS * MAX_LINEAS_LCS) crudo = [...a.map((texto) => ({ tipo: 'menos' as const, texto })), ...d.map((texto) => ({ tipo: 'mas' as const, texto }))]
  else {
    // la tabla de la subsecuencia común, de atrás adelante, y el camino que la recorre
    const n = a.length, m = d.length
    const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === d[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!)
    crudo = []
    let i = 0, j = 0
    while (i < n && j < m) {
      if (a[i] === d[j]) { crudo.push({ tipo: 'igual', texto: a[i]! }); i++; j++ }
      else if (t[i + 1]![j]! >= t[i]![j + 1]!) crudo.push({ tipo: 'menos', texto: a[i++]! })
      else crudo.push({ tipo: 'mas', texto: d[j++]! })
    }
    while (i < n) crudo.push({ tipo: 'menos', texto: a[i++]! })
    while (j < m) crudo.push({ tipo: 'mas', texto: d[j++]! })
  }
  // el número de línea en el fichero de antes (a) y en el de después (n): la que entra no tiene a, la que sale no tiene n
  let viejo = 0, nuevo = 0
  const numerado = crudo.map((l) => (l.tipo === 'menos' ? { ...l, a: ++viejo } : l.tipo === 'mas' ? { ...l, n: ++nuevo } : { ...l, a: ++viejo, n: ++nuevo }))
  // lo que no cambia y queda lejos de un cambio se pliega
  const cerca = new Array<boolean>(numerado.length).fill(false)
  numerado.forEach((l, k) => { if (l.tipo !== 'igual') for (let x = Math.max(0, k - contexto); x <= Math.min(numerado.length - 1, k + contexto); x++) cerca[x] = true })
  const out: LineaCambio[] = []
  for (let k = 0; k < numerado.length; k++) {
    if (cerca[k]) { out.push(numerado[k]!); continue }
    const u = out[out.length - 1]
    if (u && u.tipo === 'pliegue') u.lineas++
    else out.push({ tipo: 'pliegue', lineas: 1 })
  }
  return out
}

/** La velocidad de reproducción: cuánto avanza la película por cada segundo de verdad. Una tarea larga no se ve en tiempo
 *  real: se busca que entera dure entre 20 y 60 s, con escalones redondos que se entienden («×8»). */
export const VELOCIDADES = [1, 2, 4, 8, 16, 32, 64, 128] as const
export function velocidadPara(duracionMs: number): number {
  const objetivo = 30_000
  return VELOCIDADES.find((v) => duracionMs / v <= objetivo) ?? VELOCIDADES[VELOCIDADES.length - 1]!
}

/** El icono de quien trabajaba, desde cómo lo ve la persona: «Claude · tu suscripción» → claude, «OpenRouter · tu clave» → clave:openrouter. */
export function idDeProveedor(dicho: string): string {
  const [nombre = '', forma = ''] = dicho.split(' · ')
  const base = nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
  return /clave/.test(forma) ? `clave:${base}` : base
}

/** Quiénes trabajaron, en orden y sin repetir seguidos: el viaje de la tarea de un proveedor a otro. */
export function viajeDe(fotos: readonly Fotograma[]): string[] {
  const out: string[] = []
  for (const f of fotos) if (out[out.length - 1] !== f.proveedor) out.push(f.proveedor)
  return out
}

/** El primer fotograma que tocó cada fichero: para saltar a él desde la lista. */
export function primeraVezDe(fotos: readonly Fotograma[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const f of fotos) for (const c of f.cambios ?? []) if (!m.has(c.ruta)) m.set(c.ruta, f.n)
  return m
}

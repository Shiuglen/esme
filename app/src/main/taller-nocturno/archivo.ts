// El archivo de variantes: todas las versiones de sí misma que Esme ha probado, con lo que rindió cada una.
//
// Es la pieza de la Darwin Gödel Machine que más la separa de una búsqueda ingenua: no se tira lo que perdió. Una variante
// que hoy no gana puede ser el padre de la que gane mañana, así que el archivo guarda todas y elige de quién partir con
// una mezcla de mérito y novedad (lo que rindió, y lo poco que se ha explorado a partir de ella). Así no se queda atascado
// mejorando una sola línea.
//
// Vive en `<datos>/taller/variantes.jsonl`: solo se añade, y al leer manda la última línea de cada variante.
//
// Lo que manda de verdad lo dice el genoma activo (genoma/activo.ts), no este archivo: si la persona deshace una mejora,
// `conciliar` lo apunta aquí (queda «retirada») y lo que deshizo no se vuelve a proponer, ni solo ni dentro de otro cambio.
import type { Corrida } from './juzgar'

export type EstadoVariante = 'nueva' | 'probada' | 'descartada' | 'promovida' | 'retirada'
export type Variante = {
  v: 1
  id: string
  /** De quién salió. La base (la configuración de serie) no tiene padre. */
  padre: string | null
  /** Lo que cambia frente a la base del genoma (nunca el genoma entero: si la base cambia, la variante sigue diciendo lo suyo). */
  cambios: Record<string, unknown>
  huella: string
  /** La huella de la configuración de serie contra la que se probó. Si esa cambia (una versión nueva de Esme), lo medido deja de valer. */
  base?: string
  /** Lo que cambia, en una frase para la persona. */
  frase: string
  creada: number
  corridas: Corrida[]
  estado: EstadoVariante
  motivo?: string
}

export const BASE = 'base'
/** El motivo de una variante que no promovió la noche: la puso la persona. */
export const ELEGIDA_POR_TI = 'la elegiste tú'

const esVariante = (x: unknown): x is Variante => {
  const v = x as Partial<Variante> | null
  return !!v && v.v === 1 && typeof v.id === 'string' && (v.padre === null || typeof v.padre === 'string') && !!v.cambios
    && typeof v.cambios === 'object' && typeof v.huella === 'string' && Array.isArray(v.corridas) && typeof v.estado === 'string'
}

/** Lee el archivo: la última línea de cada variante, en el orden en que nacieron. Una línea rota no tira el resto. */
export function leerArchivo(texto: string): Variante[] {
  const ultima = new Map<string, Variante>()
  for (const l of texto.split('\n')) {
    if (!l.trim()) continue
    try { const v = JSON.parse(l) as unknown; if (esVariante(v)) ultima.set(v.id, v) } catch { /* línea ilegible */ }
  }
  return [...ultima.values()].sort((a, b) => a.creada - b.creada)
}

/** Una variante como línea del archivo. */
export const lineaDe = (v: Variante): string => `${JSON.stringify(v)}\n`

/** Lo que se probó contra la configuración de serie de ahora. Lo demás midió otra cosa y no se compara con esto. */
export function deEstaBase(archivo: readonly Variante[], huellaBase: string): Variante[] {
  return archivo.filter((v) => (v.id === BASE ? v.huella === huellaBase : (v.base ?? huellaBase) === huellaBase))
}

/** ¿Lleva `cambios` dentro todo lo de `de` (cada gen, con el mismo valor)? */
export function contiene(cambios: Record<string, unknown>, de: Record<string, unknown>): boolean {
  const suyos = Object.entries(de)
  return suyos.length > 0 && suyos.every(([k, x]) => k in cambios && JSON.stringify(cambios[k]) === JSON.stringify(x))
}

/** Los cambios que la persona deshizo. No se vuelven a proponer, ni solos ni dentro de otro (proponer.ts, elegirPadre). */
export const vetados = (archivo: readonly Variante[]): Record<string, unknown>[] => archivo.filter((v) => v.estado === 'retirada').map((v) => v.cambios)

/** La parte de las tareas vistas que pasó una variante (las corridas sin fallo de la máquina). null si no corrió ninguna. */
export function acierto(v: Pick<Variante, 'corridas'>): number | null {
  const vistas = v.corridas.filter((c) => c.grupo === 'vista' && !c.error)
  return vistas.length ? vistas.filter((c) => c.pasa).length / vistas.length : null
}

/** La variante que manda ahora: la última promovida que no se retiró, o la base. */
export function actual(archivo: readonly Variante[]): Variante | undefined {
  return [...archivo].reverse().find((v) => v.estado === 'promovida') ?? archivo.find((v) => v.id === BASE)
}

/** De quién parte la variante de esta noche. Como en la DGM: el peso de cada una crece con lo que acertó (una sigmoide
 *  alrededor de la mediana del archivo) y baja con los hijos que ya tiene. Lo descartado también puede ser padre: no
 *  ganó, pero puede llevar a algo que gane. Las que no han corrido nada no cuentan, ni lo que la persona deshizo o lo
 *  lleva dentro: sus hijas se lo devolverían. `azar` da un número en [0, 1). */
export function elegirPadre(archivo: readonly Variante[], azar: () => number): Variante | undefined {
  const vetos = vetados(archivo)
  const con = archivo.filter((v) => !vetos.some((r) => contiene(v.cambios, r))).map((v) => ({ v, a: acierto(v) })).filter((x): x is { v: Variante; a: number } => x.a !== null)
  if (!con.length) return actual(archivo)
  const orden = con.map((x) => x.a).sort((a, b) => a - b)
  const mediana = orden[Math.floor(orden.length / 2)]
  const hijos = new Map<string, number>()
  for (const v of archivo) if (v.padre) hijos.set(v.padre, (hijos.get(v.padre) ?? 0) + 1)
  const pesos = con.map(({ v, a }) => (1 / (1 + Math.exp(-10 * (a - mediana)))) / (1 + (hijos.get(v.id) ?? 0)))
  const total = pesos.reduce((s, p) => s + p, 0)
  let r = azar() * total
  for (let i = 0; i < con.length; i++) { r -= pesos[i]; if (r < 0) return con[i].v }
  return con[con.length - 1].v
}

/** Pone el archivo de acuerdo con lo que manda de verdad. `activa` es la variante en vigor del genoma (null: la base).
 *  Devuelve las variantes que hay que guardar:
 *  - las mejoras que la persona deshizo quedan «retiradas», de la última hacia atrás, hasta dar con la que manda;
 *  - una retadora a medias que lleve dentro algo deshecho se descarta: si ganara, se lo devolvería;
 *  - si manda algo que el archivo no tiene por promovido (lo eligió la persona), entra como la que manda: las siguientes
 *    se miden contra ella y no contra una que ya no trabaja. */
export function conciliar(archivo: readonly Variante[], o: { huellaBase: string; activa: { huella: string; cambios: Record<string, unknown>; frase: string } | null; ahora: number }): Variante[] {
  const mias = deEstaBase(archivo, o.huellaBase)
  const manda = o.activa?.huella ?? o.huellaBase
  const cambiadas: Variante[] = []
  const promovidas = mias.filter((v) => v.estado === 'promovida')
  while (promovidas.length && promovidas[promovidas.length - 1].huella !== manda) cambiadas.push({ ...promovidas.pop()!, estado: 'retirada', motivo: 'la deshiciste' })
  if (!promovidas.length && o.activa && manda !== o.huellaBase) {
    const conocida = mias.find((v) => v.id !== BASE && v.huella === manda)
    cambiadas.push(conocida ? { ...conocida, estado: 'promovida', motivo: ELEGIDA_POR_TI }
      : { v: 1, id: `tuya-${o.ahora.toString(36)}`, padre: null, cambios: o.activa.cambios, huella: manda, base: o.huellaBase, frase: o.activa.frase, creada: o.ahora, corridas: [], estado: 'promovida', motivo: ELEGIDA_POR_TI })
  }
  const queda = (v: Variante) => cambiadas.find((c) => c.id === v.id) ?? v
  const vetos = vetados(mias.map(queda))
  for (const v of mias) {
    if (v.estado === 'nueva' && vetos.some((r) => contiene(v.cambios, r))) cambiadas.push({ ...v, estado: 'descartada', motivo: 'lleva dentro un cambio que deshiciste' })
  }
  return cambiadas
}

/** Un azar con semilla (mulberry32): la misma noche con la misma semilla elige lo mismo, y una prueba lo puede repetir. */
export function azarCon(semilla: number): () => number {
  let s = semilla >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Un trozo cualquiera pero fijo de una lista (Fisher-Yates con el azar dado): las tareas vistas con que se criba primero. */
export function muestra<T>(xs: readonly T[], n: number, azar: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a.slice(0, Math.max(0, n))
}

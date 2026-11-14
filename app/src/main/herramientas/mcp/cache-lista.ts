// La lista de herramientas de cada servidor, guardada lo que el servidor diga (docs/specification/2026-07-28/server/
// utilities/caching.mdx): `ttlMs` es cuánto vale fresca; `cacheScope: "private"` quiere decir que solo vale para la
// misma autorización (otro token, otra caché). Sin `ttlMs` (servidores viejos) o con 0, se pide cada vez, como antes.
// Así una conversación no vuelve a pedir `tools/list` en cada turno cuando el servidor ya dijo que no cambia.
export type Ambito = 'public' | 'private'
export type EntradaLista<T> = { valor: T; recibidaEn: number; ttlMs: number; ambito: Ambito | null; contexto: string }

/** El `ttlMs` que vale: negativo, ausente o raro es 0 (caducada al momento). Con varias páginas, el de la más corta. */
export function ttlDe(paginas: { ttlMs?: unknown }[]): number {
  if (!paginas.length) return 0
  return Math.min(...paginas.map((p) => (typeof p.ttlMs === 'number' && Number.isFinite(p.ttlMs) && p.ttlMs > 0 ? p.ttlMs : 0)))
}
/** Con que una página sea privada, lo es toda la lista. */
export function ambitoDe(paginas: { cacheScope?: unknown }[]): Ambito | null {
  if (paginas.some((p) => p.cacheScope === 'private')) return 'private'
  return paginas.length && paginas.every((p) => p.cacheScope === 'public') ? 'public' : null
}

export function entradaDe<T>(valor: T, paginas: { ttlMs?: unknown; cacheScope?: unknown }[], recibidaEn: number, contexto: string): EntradaLista<T> {
  return { valor, recibidaEn, ttlMs: ttlDe(paginas), ambito: ambitoDe(paginas), contexto }
}

/** ¿Se puede usar sin volver a pedirla? Fresca mientras `ahora < recibida + ttlMs`; la privada, solo con la misma
 * autorización. Lo que no dice su ámbito se trata como privado: es lo prudente. */
export function fresca(e: EntradaLista<unknown> | undefined, ahora: number, contexto: string): boolean {
  if (!e || !(e.ttlMs > 0)) return false
  if (e.ambito !== 'public' && e.contexto !== contexto) return false
  return ahora < e.recibidaEn + e.ttlMs
}

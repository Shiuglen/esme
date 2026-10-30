// El azar de los mundos: siempre el mismo para la misma semilla (un mundo no cambia entre arranques). Puro.

/** mulberry32: un río de números en [0, 1) que sale igual cada vez para la misma semilla. */
export function rio(semilla: number): () => number {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Ruido de valor en 1D, suave (interpolación coseno entre puntos al azar fijos): en [0, 1]. */
export function ruido1(semilla: number): (x: number) => number {
  const r = rio(semilla), puntos = Array.from({ length: 256 }, r)
  return (x) => {
    const i = Math.floor(x), f = x - i, t = (1 - Math.cos(f * Math.PI)) / 2
    const a = puntos[((i % 256) + 256) % 256], b = puntos[(((i + 1) % 256) + 256) % 256]
    return a + (b - a) * t
  }
}

/** Ruido fractal (varias octavas del de arriba): relieve con detalle grande y pequeño, en [0, 1]. */
export function fractal(semilla: number, octavas = 5): (x: number) => number {
  const capas = Array.from({ length: octavas }, (_, k) => ruido1(semilla + k * 101))
  let total = 0
  for (let k = 0; k < octavas; k++) total += 0.5 ** k
  return (x) => {
    let v = 0
    for (let k = 0; k < octavas; k++) v += capas[k](x * 2 ** k) * 0.5 ** k
    return v / total
  }
}

export const mezcla = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t)
export const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(' ')})`
export const deHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

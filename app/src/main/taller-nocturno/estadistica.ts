// Lo raro que sería un resultado si la variante no cambiara nada: dos pruebas exactas para muestras emparejadas.
//
// Una IA da distinto cada vez, y diez tareas son pocas. Sin esto, el taller de noche promovía por pura suerte una de cada
// seis variantes que no cambiaban nada (docs/resultados/2026-11-13-regla-de-noche.md). Las dos pruebas son exactas (cuentan
// todos los casos, sin aproximar) y no suponen nada de cómo se reparte el gasto: valen igual si una corrida sale cinco
// veces más cara que otra. Lo único que piden es que, si la variante no cambia nada, a cada tarea le dé igual cuál de las
// dos corridas salió mejor.

/** Wilcoxon de rangos con signo, una cola, exacto. `d` son las diferencias emparejadas (retadora − actual). Devuelve la
 *  probabilidad de ver unas diferencias tan volcadas hacia lo negativo (o más) si las dos fueran iguales. Los ceros no
 *  dicen nada y se quitan; los empates en tamaño se reparten el rango. Sin diferencias, 1: no hay con qué dudar. */
export function pMenor(d: readonly number[]): number {
  const x = d.filter((v) => v !== 0 && Number.isFinite(v))
  const n = x.length
  if (!n) return 1
  const orden = x.map((v, i) => ({ a: Math.abs(v), i })).sort((p, q) => p.a - q.a)
  // rangos por dos, para que el medio rango de un empate siga siendo entero
  const rango2 = new Array<number>(n)
  for (let i = 0; i < n;) {
    let j = i
    while (j + 1 < n && orden[j + 1].a === orden[i].a) j++
    for (let k = i; k <= j; k++) rango2[orden[k].i] = i + j + 2   // 2 × la media de los rangos (i+1)…(j+1)
    i = j + 1
  }
  const w = x.reduce((s, v, i) => s + (v > 0 ? rango2[i] : 0), 0)   // lo que suman los rangos de las que salieron peor
  // cuántas de las 2^n maneras de repartir los signos dan cada suma
  const total = rango2.reduce((s, r) => s + r, 0)
  let cuenta = new Array<number>(total + 1).fill(0)
  cuenta[0] = 1
  for (const r of rango2) {
    const sig = cuenta.slice()
    for (let s = 0; s + r <= total; s++) if (cuenta[s]) sig[s + r] += cuenta[s]
    cuenta = sig
  }
  let menor = 0
  for (let s = 0; s <= w; s++) menor += cuenta[s]
  return menor / 2 ** n
}

/** La prueba del signo, una cola, exacta: la probabilidad de ganar `gana` o más de `gana + pierde` tareas a cara o cruz.
 *  Es la de McNemar para «pasa / no pasa»: solo cuentan las tareas en que una pasó y la otra no. */
export function pGanar(gana: number, pierde: number): number {
  const n = gana + pierde
  if (n <= 0) return 1
  let c = 1, suma = 0   // c = C(n, k)
  for (let k = 0; k <= n; k++) {
    if (k >= gana) suma += c
    c = (c * (n - k)) / (k + 1)
  }
  return suma / 2 ** n
}
